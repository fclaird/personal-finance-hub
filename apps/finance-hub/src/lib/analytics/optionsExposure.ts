import { getDb } from "@/lib/db";
import type { DataMode } from "@/lib/dataMode";
import type { FlavorId } from "@/lib/flavor";
import type { AnalyticsBucketKey } from "@/lib/accountBuckets";
import { bucketFromAccount } from "@/lib/accountBuckets";
import { latestSnapshotIds, latestSnapshotScopeForMode, accountsInDataModeWhereSql } from "@/lib/holdings/latestSnapshots";
import { POSITION_MARKET_VALUE_SQL } from "@/lib/holdings/positionMarketValue";
import { buildLiveEquityMarkMap, resolveEquityMarkPx } from "@/lib/market/liveEquityMarks";
import { normalizeOptionUnderlying } from "@/lib/options/optionUnderlying";

/**
 * Portfolio-wide implied equity price for an underlying (non-option positions only),
 * matching `/api/exposure/details`: SUM(mv)/SUM(qty) across all latest snapshots in `mode`.
 */
export function portfolioImpliedEquityPrice(
  db: ReturnType<typeof getDb>,
  mode: DataMode,
  underlying: string,
  flavor: FlavorId = "main",
): number | null {
  return portfolioImpliedEquityPriceMap(db, mode, flavor).get((underlying ?? "").trim().toUpperCase()) ?? null;
}

export function portfolioImpliedEquityPriceMap(
  db: ReturnType<typeof getDb>,
  mode: DataMode,
  flavor: FlavorId = "main",
): Map<string, number> {
  const scope = latestSnapshotScopeForMode(mode);
  const snapshotIds = latestSnapshotIds(db, scope, flavor);
  if (snapshotIds.length === 0) return new Map();

  const rows = db
    .prepare(
      `
      SELECT UPPER(COALESCE(s.symbol, '')) AS symbol, SUM(p.quantity) AS qty, SUM(${POSITION_MARKET_VALUE_SQL}) AS mv
      FROM positions p
      JOIN securities s ON s.id = p.security_id
      WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
        AND s.security_type != 'option'
        AND s.security_type != 'cash'
      GROUP BY UPPER(COALESCE(s.symbol, ''))
    `,
    )
    .all({ snaps: JSON.stringify(snapshotIds) }) as Array<{ symbol: string; qty: number | null; mv: number | null }>;

  const out = new Map<string, number>();
  for (const row of rows) {
    const sym = (row.symbol ?? "").trim().toUpperCase();
    const qty = row.qty ?? 0;
    const mv = row.mv ?? 0;
    if (sym && sym !== "CASH" && qty) out.set(sym, mv / qty);
  }
  return out;
}

/** Live Schwab marks merged over snapshot-implied prices for all portfolio underlyings. */
export async function fetchPortfolioEquityMarkPriceMap(
  db: ReturnType<typeof getDb>,
  mode: DataMode = "auto",
  flavor: FlavorId = "main",
): Promise<Map<string, number>> {
  const implied = portfolioImpliedEquityPriceMap(db, mode, flavor);
  const scope = latestSnapshotScopeForMode(mode);
  const snapshotIds = latestSnapshotIds(db, scope, flavor);
  const symbols = new Set(implied.keys());

  if (snapshotIds.length > 0) {
    const optionRows = db
      .prepare(
        `
        SELECT us.symbol AS us_symbol, sec.symbol AS option_symbol
        FROM positions p
        JOIN securities sec ON sec.id = p.security_id
        LEFT JOIN securities us ON us.id = sec.underlying_security_id
        WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
          AND sec.security_type = 'option'
      `,
      )
      .all({ snaps: JSON.stringify(snapshotIds) }) as Array<{
      us_symbol: string | null;
      option_symbol: string | null;
    }>;
    for (const row of optionRows) {
      const sym = normalizeOptionUnderlying(row.us_symbol, row.option_symbol);
      if (sym && sym !== "CASH") symbols.add(sym);
    }
  }

  const live = await buildLiveEquityMarkMap(symbols);
  const out = new Map<string, number>();
  for (const sym of symbols) {
    const px = resolveEquityMarkPx(sym, live, new Map(), implied.get(sym));
    if (px != null) out.set(sym, px);
  }
  return out;
}

export async function portfolioEquityMarkPrice(
  db: ReturnType<typeof getDb>,
  mode: DataMode,
  underlying: string,
  flavor: FlavorId = "main",
): Promise<number | null> {
  const key = (underlying ?? "").trim().toUpperCase();
  if (key === "CASH") return 1;
  const map = await fetchPortfolioEquityMarkPriceMap(db, mode, flavor);
  return map.get(key) ?? null;
}

export type ExposureRow = {
  underlyingSymbol: string;
  spotMarketValue: number;
  heldShares: number;
  syntheticMarketValue: number;
  syntheticShares: number;
  /** Sum of option contract market_value for this underlying (liquidating value from snapshots). */
  optionsMarkMarketValue: number;
};

export type BucketExposure = {
  bucketKey: AnalyticsBucketKey;
  exposure: ExposureRow[];
};

const DEFAULT_CONTRACT_MULTIPLIER = 100;

/** Delta for synthetic exposure: current row, else latest same account+option security. */
export const EFFECTIVE_OPTION_DELTA_SQL = `
  COALESCE(
    CASE WHEN og.delta IS NOT NULL AND ABS(og.delta) > 1e-12 THEN og.delta END,
    (
      SELECT og2.delta
      FROM positions p2
      JOIN holding_snapshots hs2 ON hs2.id = p2.snapshot_id
      JOIN option_greeks og2 ON og2.position_id = p2.id
      WHERE hs2.account_id = hs.account_id
        AND p2.security_id = p.security_id
        AND og2.delta IS NOT NULL
        AND ABS(og2.delta) > 1e-12
      ORDER BY hs2.as_of DESC, hs2.created_at DESC
      LIMIT 1
    ),
    0
  )
`;

export function impliedPriceMapForSnapshot(db: ReturnType<typeof getDb>, snapshotId: string): Map<string, number> {
  const spot = db
    .prepare(
      `
        SELECT
          COALESCE(sec.symbol, 'UNKNOWN') AS symbol,
          SUM(${POSITION_MARKET_VALUE_SQL}) AS mv,
          SUM(COALESCE(p.quantity, 0)) AS qty
        FROM positions p
        JOIN securities sec ON sec.id = p.security_id
        WHERE p.snapshot_id = ?
          AND sec.security_type != 'option'
          AND sec.security_type != 'cash'
        GROUP BY COALESCE(sec.symbol, 'UNKNOWN')
      `,
    )
    .all(snapshotId) as Array<{ symbol: string; mv: number; qty: number }>;

  const implied = new Map<string, number>();
  for (const r of spot) {
    const symKey = (r.symbol ?? "").trim().toUpperCase();
    if (!symKey || symKey === "CASH") continue;
    const qtyRow = db
      .prepare(
        `
          SELECT SUM(quantity) AS qty, SUM(${POSITION_MARKET_VALUE_SQL}) AS mv
          FROM positions p
          JOIN securities sec ON sec.id = p.security_id
          WHERE p.snapshot_id = ?
            AND sec.symbol = ?
            AND sec.security_type != 'option'
        `,
      )
      .get(snapshotId, r.symbol) as { qty: number | null; mv: number | null } | undefined;
    const qty = qtyRow?.qty ?? 0;
    const mv = qtyRow?.mv ?? r.mv ?? 0;
    if (qty) implied.set(symKey, mv / qty);
  }
  return implied;
}

/** Total delta-weighted option exposure as equity MV for one account snapshot (uses portfolio-wide implied px per underlying). */
export function syntheticEquityMvForSnapshot(
  db: ReturnType<typeof getDb>,
  snapshotId: string,
  mode: DataMode = "auto",
  priceByUnderlying?: Map<string, number>,
  flavor: FlavorId = "main",
): number {
  const pxMap = priceByUnderlying ?? portfolioImpliedEquityPriceMap(db, mode, flavor);
  const rows = db
    .prepare(
      `
        SELECT
          us.symbol AS us_symbol,
          sec.symbol AS option_symbol,
          p.quantity * ? * (${EFFECTIVE_OPTION_DELTA_SQL}) AS synthetic_shares
        FROM positions p
        JOIN holding_snapshots hs ON hs.id = p.snapshot_id
        JOIN securities sec ON sec.id = p.security_id
        LEFT JOIN securities us ON us.id = sec.underlying_security_id
        LEFT JOIN option_greeks og ON og.position_id = p.id
        WHERE p.snapshot_id = ?
          AND sec.security_type = 'option'
      `,
    )
    .all(DEFAULT_CONTRACT_MULTIPLIER, snapshotId) as Array<{
    us_symbol: string | null;
    option_symbol: string | null;
    synthetic_shares: number;
  }>;

  let sum = 0;
  for (const row of rows) {
    const key = normalizeOptionUnderlying(row.us_symbol, row.option_symbol);
    if (key === "CASH") continue;
    const sh = row.synthetic_shares ?? 0;
    const px = pxMap.get(key);
    sum += sh * (px ?? 0);
  }
  return sum;
}

export function rollupExposureBuckets(buckets: BucketExposure[]): ExposureRow[] {
  const bySym = new Map<string, ExposureRow>();
  for (const b of buckets) {
    for (const r of b.exposure) {
      const prev = bySym.get(r.underlyingSymbol) ?? {
        underlyingSymbol: r.underlyingSymbol,
        spotMarketValue: 0,
        heldShares: 0,
        syntheticMarketValue: 0,
        syntheticShares: 0,
        optionsMarkMarketValue: 0,
      };
      prev.spotMarketValue += r.spotMarketValue;
      prev.heldShares += r.heldShares;
      prev.syntheticMarketValue += r.syntheticMarketValue;
      prev.syntheticShares += r.syntheticShares;
      prev.optionsMarkMarketValue += r.optionsMarkMarketValue;
      bySym.set(r.underlyingSymbol, prev);
    }
  }

  const out = Array.from(bySym.values());
  out.sort(
    (a, b) => Math.abs(b.spotMarketValue + b.syntheticMarketValue) - Math.abs(a.spotMarketValue + a.syntheticMarketValue),
  );
  return out;
}

export function getUnderlyingExposureRollup(
  mode: DataMode = "auto",
  equityMarkMap?: Map<string, number>,
  flavor: FlavorId = "main",
  db: ReturnType<typeof getDb> = getDb(),
): ExposureRow[] {
  return rollupExposureBuckets(getUnderlyingExposureByBucket(mode, equityMarkMap, flavor, db));
}

export function getUnderlyingExposureByBucket(
  mode: DataMode = "auto",
  equityMarkMap?: Map<string, number>,
  flavor: FlavorId = "main",
  db: ReturnType<typeof getDb> = getDb(),
): BucketExposure[] {
  const scope = latestSnapshotScopeForMode(mode);
  const snapshotIds = latestSnapshotIds(db, scope, flavor);
  if (snapshotIds.length === 0) return [];

  const snapshotIdSet = new Set(snapshotIds);
  const snapsJson = JSON.stringify(snapshotIds);

  const snapshots = db
    .prepare(
      `
      SELECT a.name AS account_name, a.nickname AS account_nickname, a.account_bucket AS account_bucket, hs.id AS snapshot_id
      FROM holding_snapshots hs
      JOIN accounts a ON a.id = hs.account_id
      WHERE hs.id IN (SELECT value FROM json_each(@snaps))
        AND ${accountsInDataModeWhereSql(mode, flavor, "a")}
    `,
    )
    .all({ snaps: snapsJson }) as Array<{ account_name: string; account_nickname: string | null; account_bucket: string | null; snapshot_id: string }>;

  const snapshotToBucket = new Map<string, AnalyticsBucketKey>();
  for (const s of snapshots) {
    if (!snapshotIdSet.has(s.snapshot_id)) continue;
    snapshotToBucket.set(
      s.snapshot_id,
      bucketFromAccount(s.account_name, s.account_nickname, s.account_bucket),
    );
  }
  if (snapshotToBucket.size === 0) return [];

  const byBucket = new Map<AnalyticsBucketKey, Map<string, ExposureRow>>();

  function rowFor(bucket: AnalyticsBucketKey, sym: string): ExposureRow {
    if (!byBucket.has(bucket)) byBucket.set(bucket, new Map());
    const map = byBucket.get(bucket)!;
    const prev = map.get(sym) ?? {
      underlyingSymbol: sym,
      spotMarketValue: 0,
      heldShares: 0,
      syntheticMarketValue: 0,
      syntheticShares: 0,
      optionsMarkMarketValue: 0,
    };
    return prev;
  }

  function commit(bucket: AnalyticsBucketKey, sym: string, row: ExposureRow) {
    byBucket.get(bucket)!.set(sym, row);
  }

  const spot = db
    .prepare(
      `
        SELECT
          p.snapshot_id,
          COALESCE(sec.symbol, 'UNKNOWN') AS symbol,
          SUM(${POSITION_MARKET_VALUE_SQL}) AS mv,
          SUM(COALESCE(p.quantity, 0)) AS qty,
          MAX(CASE
            WHEN a.id LIKE 'manual_%' AND (sec.security_type = 'fund' OR a.account_bucket = '529')
            THEN 1 ELSE 0
          END) AS is_plan_fund
        FROM positions p
        JOIN securities sec ON sec.id = p.security_id
        JOIN holding_snapshots hs ON hs.id = p.snapshot_id
        JOIN accounts a ON a.id = hs.account_id
        WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
          AND sec.security_type != 'option'
          AND sec.security_type != 'cash'
        GROUP BY p.snapshot_id, COALESCE(sec.symbol, 'UNKNOWN')
      `,
    )
    .all({ snaps: snapsJson }) as Array<{
    snapshot_id: string;
    symbol: string;
    mv: number;
    qty: number;
    is_plan_fund: number;
  }>;

  // Plan/529 fund share counts are synthetic proxies: heldShares × public NAV is meaningless,
  // so keep their statement-anchored stored MV instead of re-marking against the live NAV below.
  // Keyed by bucket so a 529 fund ticker does not freeze brokerage spot or option synthetic MV.
  const planFundKeys = new Set<string>();

  for (const r of spot) {
    const bucket = snapshotToBucket.get(r.snapshot_id);
    if (!bucket) continue;
    const symKey = (r.symbol ?? "").trim().toUpperCase();
    if (symKey === "CASH") continue;
    if (r.is_plan_fund) planFundKeys.add(`${bucket}:${symKey}`);
    const prev = rowFor(bucket, symKey);
    prev.spotMarketValue += r.mv;
    prev.heldShares += r.qty ?? 0;
    commit(bucket, symKey, prev);
  }

  const syntheticRows = db
    .prepare(
      `
        SELECT
          p.snapshot_id,
          us.symbol AS us_symbol,
          sec.symbol AS option_symbol,
          p.quantity * @mult * (${EFFECTIVE_OPTION_DELTA_SQL}) AS synthetic_shares
        FROM positions p
        JOIN holding_snapshots hs ON hs.id = p.snapshot_id
        JOIN securities sec ON sec.id = p.security_id
        LEFT JOIN securities us ON us.id = sec.underlying_security_id
        LEFT JOIN option_greeks og ON og.position_id = p.id
        WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
          AND sec.security_type = 'option'
      `,
    )
    .all({ snaps: snapsJson, mult: DEFAULT_CONTRACT_MULTIPLIER }) as Array<{
    snapshot_id: string;
    us_symbol: string | null;
    option_symbol: string | null;
    synthetic_shares: number;
  }>;

  for (const row of syntheticRows) {
    const bucket = snapshotToBucket.get(row.snapshot_id);
    if (!bucket) continue;
    const sym = normalizeOptionUnderlying(row.us_symbol, row.option_symbol);
    if (sym === "CASH") continue;
    const prev = rowFor(bucket, sym);
    prev.syntheticShares += row.synthetic_shares ?? 0;
    commit(bucket, sym, prev);
  }

  const optionMarkRows = db
    .prepare(
      `
        SELECT
          p.snapshot_id,
          us.symbol AS us_symbol,
          sec.symbol AS option_symbol,
          COALESCE(p.market_value, 0) AS mv
        FROM positions p
        JOIN securities sec ON sec.id = p.security_id
        LEFT JOIN securities us ON us.id = sec.underlying_security_id
        WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
          AND sec.security_type = 'option'
      `,
    )
    .all({ snaps: snapsJson }) as Array<{
    snapshot_id: string;
    us_symbol: string | null;
    option_symbol: string | null;
    mv: number;
  }>;

  for (const row of optionMarkRows) {
    const bucket = snapshotToBucket.get(row.snapshot_id);
    if (!bucket) continue;
    const sym = normalizeOptionUnderlying(row.us_symbol, row.option_symbol);
    if (sym === "CASH") continue;
    const prev = rowFor(bucket, sym);
    prev.optionsMarkMarketValue += row.mv ?? 0;
    commit(bucket, sym, prev);
  }

  const priceByUnderlying = new Map(equityMarkMap ?? portfolioImpliedEquityPriceMap(db, mode, flavor));
  // An option-only underlying has no share print in the implied map, so synthetic
  // market value stayed 0 and the phone book dropped the name. Use the latest cached close.
  fillMissingSyntheticPrices(db, priceByUnderlying, byBucket);
  for (const [bucketKey, m] of byBucket.entries()) {
    for (const row of m.values()) {
      const px = priceByUnderlying.get(row.underlyingSymbol);
      if (px == null) continue;
      // Plan/529 funds: preserve statement-anchored spot MV for this bucket only.
      if (!planFundKeys.has(`${bucketKey}:${row.underlyingSymbol}`) && row.heldShares > 0) {
        row.spotMarketValue = row.heldShares * px;
      }
      row.syntheticMarketValue = row.syntheticShares * px;
    }
  }

  const out: BucketExposure[] = [];
  for (const [bucketKey, m] of byBucket.entries()) {
    const exposure = Array.from(m.values()).sort(
      (a, b) => Math.abs(b.spotMarketValue + b.syntheticMarketValue) - Math.abs(a.spotMarketValue + a.syntheticMarketValue),
    );
    out.push({ bucketKey, exposure });
  }

  const bucketOrder: Record<AnalyticsBucketKey, number> = { retirement: 0, brokerage: 1, "529": 2 };
  out.sort((a, b) => bucketOrder[a.bucketKey] - bucketOrder[b.bucketKey]);
  return out;
}

/** Latest cached close for underlyings whose delta exposure has no price yet. Schwab wins a same-day tie. */
function fillMissingSyntheticPrices(
  db: ReturnType<typeof getDb>,
  prices: Map<string, number>,
  byBucket: Map<AnalyticsBucketKey, Map<string, ExposureRow>>,
): void {
  const missing: string[] = [];
  for (const rows of byBucket.values()) {
    for (const row of rows.values()) {
      if (prices.has(row.underlyingSymbol) || row.syntheticShares === 0) continue;
      missing.push(row.underlyingSymbol);
    }
  }
  if (missing.length === 0) return;
  const keys = [...new Set(missing.map((symbol) => symbol.trim().toUpperCase()).filter(Boolean))];
  if (keys.length === 0) return;
  const placeholders = keys.map(() => "?").join(", ");
  const cached = db
    .prepare(
      `SELECT pp.symbol AS symbol, pp.provider AS provider, pp.close AS close
       FROM price_points pp
       INNER JOIN (
         SELECT symbol, MAX(date) AS date
         FROM price_points
         WHERE symbol IN (${placeholders})
         GROUP BY symbol
       ) latest ON latest.symbol = pp.symbol AND latest.date = pp.date`,
    )
    .all(...keys) as Array<{ symbol: string; provider: string; close: number }>;
  const best = new Map<string, { close: number; provider: string }>();
  for (const row of cached) {
    const symbol = row.symbol.trim().toUpperCase();
    if (!(row.close > 0)) continue;
    const prev = best.get(symbol);
    if (!prev || (row.provider === "schwab" && prev.provider !== "schwab")) {
      best.set(symbol, { close: row.close, provider: row.provider });
    }
  }
  for (const [symbol, row] of best.entries()) {
    if (!prices.has(symbol)) prices.set(symbol, row.close);
  }
}
