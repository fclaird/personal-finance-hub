import type Database from "better-sqlite3";

import { logError } from "@/lib/log";
import { defaultLiveStartedAtIso, dividendsForHoldingsInRange } from "@/lib/dividends/forwardSnap";
import { addUtcDays, isoDateUtc, iterateUtcDatesInclusive } from "@/lib/dividends/dates";
import { fetchSchwabQuotesNormalized } from "@/lib/dividends/dividendModelQuotes";
import { dividendProducerSymbols } from "@/lib/dividends/dividendProducingFilter";
import { isSchwabFundLike } from "@/lib/dividends/holdingCategory";

import { aggregateBySymbol, dividendAccountWhereSql, loadLatestSchwabPositionRows } from "./schwabDividendBook";

/** Keep each synchronous slice under the event-loop budget. */
const BOOK_FORWARD_SLICE_MS = 50;

type HoldingQty = { symbol: string; shares: number };

const CLOSE_ON_OR_BEFORE_SQL = `
  SELECT close
  FROM ohlcv_points
  WHERE provider='schwab' AND symbol=? AND interval='1d' AND ts_ms <= ?
  ORDER BY ts_ms DESC
  LIMIT 1
`;

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function createSlicePacer(limitMs = BOOK_FORWARD_SLICE_MS): () => Promise<void> {
  let start = Date.now();
  return async () => {
    if (Date.now() - start < limitMs) return;
    await yieldEventLoop();
    start = Date.now();
  };
}

/**
 * Latest in-scope snapshot ids. Changes when a holdings sync writes a new snapshot,
 * which is the input the forward snap actually depends on.
 */
export function bookForwardInputFingerprint(db: Database.Database): string {
  const rows = db
    .prepare(
      `
      SELECT a.id AS accountId, hs.id AS snapshotId
      FROM holding_snapshots hs
      JOIN accounts a ON a.id = hs.account_id
      JOIN (
        SELECT account_id, MAX(as_of) AS max_as_of
        FROM holding_snapshots
        GROUP BY account_id
      ) latest ON latest.account_id = hs.account_id AND latest.max_as_of = hs.as_of
      WHERE ${dividendAccountWhereSql()}
      ORDER BY a.id ASC, hs.id ASC
    `,
    )
    .all() as Array<{ accountId: string; snapshotId: string }>;
  if (rows.length === 0) return "none";
  return rows.map((row) => `${row.accountId}:${row.snapshotId}`).join("|");
}

/** Share counts for the dividend book, without per-symbol enrichment or cashflow scans. */
export function loadBookForwardHoldingQuantities(db: Database.Database): HoldingQty[] {
  const raw = loadLatestSchwabPositionRows(db);
  if (raw.length === 0) return [];
  const aggregated = aggregateBySymbol(raw);
  const producers = dividendProducerSymbols(
    db,
    aggregated.map((row) => row.symbol),
  );
  const out: HoldingQty[] = [];
  for (const row of aggregated) {
    if (!(row.shares > 0)) continue;
    if (isSchwabFundLike(row.securityType, row.assetType) || producers.has(row.symbol)) {
      out.push({ symbol: row.symbol, shares: row.shares });
    }
  }
  return out;
}

const BOOK_META_ID = "default";

export function ensureBookLiveStartedAt(db: Database.Database, now: Date = new Date()): string {
  const row = db
    .prepare(`SELECT live_started_at AS liveStartedAt FROM dividend_book_meta WHERE id = ?`)
    .get(BOOK_META_ID) as { liveStartedAt: string | null } | undefined;
  if (row?.liveStartedAt) return row.liveStartedAt;
  const iso = defaultLiveStartedAtIso(now);
  const updatedAt = now.toISOString();
  db.prepare(
    `
    INSERT INTO dividend_book_meta (id, live_started_at, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET live_started_at = excluded.live_started_at, updated_at = excluded.updated_at
  `,
  ).run(BOOK_META_ID, iso, updatedAt);
  return iso;
}

export function alignBookLiveStartedAtToFirstSnap(db: Database.Database): void {
  const row = db
    .prepare(`SELECT MIN(as_of) AS firstAsOf FROM dividend_book_forward_snap`)
    .get() as { firstAsOf: string | null } | undefined;
  if (!row?.firstAsOf) return;
  const iso = `${row.firstAsOf}T00:00:00.000Z`;
  db.prepare(`UPDATE dividend_book_meta SET live_started_at = ? WHERE id = ?`).run(iso, BOOK_META_ID);
}

export function latestBookSnapAsOf(db: Database.Database): string | null {
  const row = db
    .prepare(`SELECT as_of AS asOf FROM dividend_book_forward_snap ORDER BY as_of DESC LIMIT 1`)
    .get() as { asOf: string } | undefined;
  return row?.asOf ?? null;
}

export function needsBookForwardSnapCapture(db: Database.Database, now: Date = new Date()): boolean {
  const today = isoDateUtc(now);
  const latest = latestBookSnapAsOf(db);
  return latest == null || latest < today;
}

export function hasBookForwardSnapGaps(db: Database.Database, now: Date = new Date()): boolean {
  const liveStartedAt = getBookLiveStartedAt(db);
  if (!liveStartedAt) return false;
  const start = liveStartedAt.slice(0, 10);
  const today = isoDateUtc(now);
  const count = db
    .prepare(`SELECT COUNT(1) AS n FROM dividend_book_forward_snap WHERE as_of >= ? AND as_of <= ?`)
    .get(start, today) as { n: number };
  const expected = iterateUtcDatesInclusive(start, today).length;
  return count.n < expected;
}

function previousBookSnapAsOf(db: Database.Database, asOf: string): string | null {
  const row = db
    .prepare(
      `
      SELECT as_of AS asOf FROM dividend_book_forward_snap
      WHERE as_of < ?
      ORDER BY as_of DESC
      LIMIT 1
    `,
    )
    .get(asOf) as { asOf: string } | undefined;
  return row?.asOf ?? null;
}

function periodStartExclusive(
  db: Database.Database,
  asOf: string,
  liveStartedAt: string,
): string {
  const prevAsOf = previousBookSnapAsOf(db, asOf);
  if (prevAsOf) return prevAsOf;
  const start = liveStartedAt.slice(0, 10);
  return addUtcDays(start, -1);
}

export function upsertBookForwardSnapRow(
  db: Database.Database,
  asOf: string,
  nav: number | null,
  divPeriod: number,
  computedAt: string,
  today: string,
): void {
  const status = asOf < today ? "final" : "partial";
  db.prepare(
    `
    INSERT INTO dividend_book_forward_snap (as_of, nav_total, dividends_period, status, computed_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(as_of) DO UPDATE SET
      nav_total = COALESCE(excluded.nav_total, dividend_book_forward_snap.nav_total),
      dividends_period = excluded.dividends_period,
      computed_at = excluded.computed_at,
      status = excluded.status
  `,
  ).run(asOf, nav != null && nav > 0 ? nav : null, divPeriod, status, computedAt);
}

async function computeBookNavForDate(
  db: Database.Database,
  holdings: HoldingQty[],
  asOf: string,
  opts?: {
    fetchLiveQuotes?: boolean;
    closeStmt?: Database.Statement;
    pace?: () => Promise<void>;
  },
): Promise<number> {
  if (holdings.length === 0) return 0;
  const endMs = new Date(`${asOf}T23:59:59.999Z`).getTime();
  let nav = 0;

  if (opts?.fetchLiveQuotes) {
    try {
      const symbols = holdings.map((h) => h.symbol);
      const quotes = await fetchSchwabQuotesNormalized(symbols);
      for (const h of holdings) {
        const q = quotes.get(h.symbol);
        const px = q?.last ?? q?.mark ?? q?.close ?? null;
        if (px != null && Number.isFinite(px) && px > 0) nav += h.shares * px;
        if (opts.pace) await opts.pace();
      }
    } catch (e) {
      logError("book_forward_snap_quotes", e);
    }
  }

  if (nav <= 0) {
    const closeStmt = opts?.closeStmt ?? db.prepare(CLOSE_ON_OR_BEFORE_SQL);
    for (const h of holdings) {
      const row = closeStmt.get(h.symbol.toUpperCase(), endMs) as { close: number | null } | undefined;
      const px = row?.close;
      if (typeof px === "number" && Number.isFinite(px) && px > 0) nav += h.shares * px;
      if (opts?.pace) await opts.pace();
    }
  }

  return nav;
}

export async function captureBookForwardSnap(
  db: Database.Database,
  now: Date = new Date(),
  opts?: { fetchLiveQuotes?: boolean; asOf?: string; holdings?: HoldingQty[] },
): Promise<{ ok: boolean; asOf: string }> {
  const withShares = opts?.holdings ?? loadBookForwardHoldingQuantities(db);
  if (withShares.length === 0) return { ok: false, asOf: "" };

  const liveStartedAt = ensureBookLiveStartedAt(db, now);
  const today = isoDateUtc(now);
  const asOf = opts?.asOf ?? today;
  const computedAt = now.toISOString();

  const nav = await computeBookNavForDate(db, withShares, asOf, {
    fetchLiveQuotes: opts?.fetchLiveQuotes === true && asOf === today,
  });

  const periodStart = periodStartExclusive(db, asOf, liveStartedAt);
  const divPeriod = dividendsForHoldingsInRange(db, withShares, periodStart, asOf);

  upsertBookForwardSnapRow(db, asOf, nav > 0 ? nav : null, divPeriod, computedAt, today);

  db.prepare(`UPDATE dividend_book_meta SET updated_at = ? WHERE id = ?`).run(computedAt, BOOK_META_ID);

  return { ok: true, asOf };
}

export async function backfillBookForwardSnaps(
  db: Database.Database,
  now: Date = new Date(),
  holdings?: HoldingQty[],
): Promise<{ filled: number }> {
  const withShares = holdings ?? loadBookForwardHoldingQuantities(db);
  if (withShares.length === 0) return { filled: 0 };

  const liveStartedAt = ensureBookLiveStartedAt(db, now);
  const start = liveStartedAt.slice(0, 10);
  const today = isoDateUtc(now);
  const existing = new Set(
    (
      db
        .prepare(`SELECT as_of AS asOf FROM dividend_book_forward_snap WHERE as_of >= ? AND as_of <= ?`)
        .all(start, today) as Array<{ asOf: string }>
    ).map((r) => r.asOf),
  );

  let filled = 0;
  const computedAt = now.toISOString();
  const pace = createSlicePacer();
  const closeStmt = db.prepare(CLOSE_ON_OR_BEFORE_SQL);

  for (const asOf of iterateUtcDatesInclusive(start, today)) {
    if (existing.has(asOf)) continue;
    const nav = await computeBookNavForDate(db, withShares, asOf, {
      fetchLiveQuotes: false,
      closeStmt,
      pace,
    });
    const periodStart = periodStartExclusive(db, asOf, liveStartedAt);
    const divPeriod = dividendsForHoldingsInRange(db, withShares, periodStart, asOf);
    upsertBookForwardSnapRow(db, asOf, nav > 0 ? nav : null, divPeriod, computedAt, today);
    filled += 1;
    await pace();
  }

  if (filled > 0) alignBookLiveStartedAtToFirstSnap(db);

  return { filled };
}

export async function syncBookForwardSnaps(
  db: Database.Database,
  now: Date = new Date(),
  opts?: { fetchLiveQuotes?: boolean; backfill?: boolean },
): Promise<{ ok: boolean; asOf: string; backfilled: number }> {
  const holdings = loadBookForwardHoldingQuantities(db);
  if (holdings.length === 0) return { ok: false, asOf: "", backfilled: 0 };
  await yieldEventLoop();
  const backfill =
    opts?.backfill !== false ? await backfillBookForwardSnaps(db, now, holdings) : { filled: 0 };
  const snap = await captureBookForwardSnap(db, now, { fetchLiveQuotes: opts?.fetchLiveQuotes, holdings });
  alignBookLiveStartedAtToFirstSnap(db);
  return { ok: snap.ok, asOf: snap.asOf, backfilled: backfill.filled };
}

export function getBookLiveStartedAt(db: Database.Database): string | null {
  const row = db
    .prepare(`SELECT live_started_at AS liveStartedAt FROM dividend_book_meta WHERE id = ?`)
    .get(BOOK_META_ID) as { liveStartedAt: string | null } | undefined;
  return row?.liveStartedAt ?? null;
}
