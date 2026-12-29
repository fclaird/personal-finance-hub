import type Database from "better-sqlite3";

import { getGlanceAlignedPortfolioValueSeriesByBucket } from "@/lib/analytics/glanceAlignedPerformance";
import type { PortfolioValuePoint } from "@/lib/analytics/performance";
import { futuresWeekContaining, rollingFuturesWeeks, tradeFallsInWeeks } from "@/lib/analytics/futuresWeek";
import {
  parsePeriodKind,
  resolvePeriodWindow,
  type PeriodKind,
  type PeriodWindow,
} from "@/lib/analytics/periodWindows";
import { getDb } from "@/lib/db";
import type { FlavorId } from "@/lib/flavor";
import { accountsInFlavorWhereSql } from "@/lib/flavors/accounts";
import { ensureBenchmarkHistory } from "@/lib/market/benchmarks";
import { securityLegsOf, type SchwabTxnItem, type SchwabTxnRaw } from "@/lib/schwab/transactionNormalize";
import { SCHWAB_CASH_FLOW_TRANSACTION_TYPES } from "@/lib/terminal/portfolioCashFlows";
import { closeOnOrBefore, lastPointOnOrBefore, portfolioAsOfIsoDate } from "@/lib/portfolio/snapshots";
import { holdingTermForDates, type HoldingTerm } from "@/lib/tax/holdingPeriod";
import { taxBucketFromAccount, type TaxBucket } from "@/lib/tax/taxScope";
import { flagWashSales, type WashSaleLotEvent } from "@/lib/tax/washSale";
import { nyYmd } from "@/lib/market/usEquitySession";
import { bucketFromAccount } from "@/lib/accountBuckets";
import { latestSnapshotIdForAccount } from "@/lib/holdings/latestSnapshots";

/** Joint brokerage is the taxable realized bucket. Retirement / 529 stay tax-sheltered. */
export type RealizedGainScope = "joint_brokerage" | "retirement";

export type RealizedTradeRow = {
  id: string;
  tradeDate: string;
  tradedAt: string | null;
  accountId: string;
  accountLabel: string;
  scope: RealizedGainScope;
  taxBucket: TaxBucket;
  symbol: string | null;
  description: string | null;
  realizedDollars: number | null;
  acquiredYmd: string | null;
  holdingDays: number | null;
  holdingTerm: HoldingTerm;
  shortTermDollars: number | null;
  longTermDollars: number | null;
  washSale: boolean;
  washSaleIra: boolean;
};

export type PeriodReportMetrics = {
  netBalance: number | null;
  startValue: number | null;
  endValue: number | null;
  plDollars: number | null;
  plPct: number | null;
  sessionCashFlow: number | null;
  /** Taxable (joint brokerage) realized dollars. Null when the ledger is incomplete and empty. */
  realizedDollars: number | null;
  realizedTaxableDollars: number | null;
  realizedShelteredDollars: number | null;
  realizedShortTermDollars: number | null;
  realizedLongTermDollars: number | null;
  washSaleCount: number;
  unrealizedTaxableLosses: number | null;
  /** "Period P&L" when a print exists on the start anchor; otherwise "since <date>". */
  plTitle: string;
  vsSpy: number | null;
  vsQqq: number | null;
  portfolioPct: number | null;
  spyPct: number | null;
  qqqPct: number | null;
};

const JOINT_BROKERAGE_NICKNAME = "joint_brokerage";

/** Classify realized P&L bucket from account nickname (`joint_brokerage` vs everything else). */
export function realizedGainScopeForNickname(nickname: string | null | undefined): RealizedGainScope {
  return (nickname ?? "").trim().toLowerCase() === JOINT_BROKERAGE_NICKNAME ? "joint_brokerage" : "retirement";
}

export function realizedGainScopeForAccount(
  name: string,
  nickname: string | null | undefined,
  accountBucket?: string | null,
): RealizedGainScope {
  if ((nickname ?? "").trim().toLowerCase() === JOINT_BROKERAGE_NICKNAME) return "joint_brokerage";
  return taxBucketFromAccount(name, nickname, accountBucket) === "taxable" ? "joint_brokerage" : "retirement";
}

function accountDisplayLabel(nickname: string | null, name: string): string {
  const n = (nickname ?? "").trim();
  return n || name;
}

function sumRealizedDollars(trades: RealizedTradeRow[]): number | null {
  let sum = 0;
  let saw = false;
  for (const trade of trades) {
    if (trade.realizedDollars == null || !Number.isFinite(trade.realizedDollars)) continue;
    sum += trade.realizedDollars;
    saw = true;
  }
  return saw ? Math.round(sum * 100) / 100 : null;
}

export type PeriodReportResult = {
  period: PeriodKind;
  window: PeriodWindow;
  metrics: PeriodReportMetrics;
  trades: RealizedTradeRow[];
  tradeLedgerComplete: boolean;
  footnotes: string[];
};

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function pickGainLoss(obj: Record<string, unknown>): number | null {
  for (const key of ["gainLoss", "realizedGainLoss", "realizedGain", "gain"]) {
    const n = asNumber(obj[key]);
    if (n != null) return n;
  }
  return null;
}

function legQty(leg: SchwabTxnItem): number | null {
  return asNumber(leg.quantity) ?? asNumber(leg.amount);
}

function legPerUnit(leg: SchwabTxnItem): number | null {
  const qty = legQty(leg);
  const cost = asNumber(leg.cost);
  if (qty == null || cost == null || Math.abs(qty) < 1e-9) return null;
  return Math.abs(cost) / Math.abs(qty);
}

export type FifoLot = { qty: number; perUnit: number; acquiredYmd?: string | null };

export type FifoMatch = {
  qty: number;
  gain: number;
  acquiredYmd: string | null;
};

/** Match a CLOSING leg against OPENING lots (FIFO). Exported for tests. */
export function fifoMatchClosingLeg(
  lots: FifoLot[],
  closeQty: number,
  closePerUnit: number,
): { gain: number; complete: boolean; matches: FifoMatch[] } {
  let remaining = closeQty;
  let gain = 0;
  const matches: FifoMatch[] = [];

  while (Math.abs(remaining) > 1e-9) {
    if (lots.length === 0) return { gain, complete: false, matches };
    const lot = lots[0]!;
    if (lot.qty * remaining > 0) return { gain, complete: false, matches };
    const matched = Math.sign(remaining) * Math.min(Math.abs(lot.qty), Math.abs(remaining));
    const piece =
      lot.qty > 0 ? (closePerUnit - lot.perUnit) * Math.abs(matched) : (lot.perUnit - closePerUnit) * Math.abs(matched);
    gain += piece;
    matches.push({ qty: Math.abs(matched), gain: piece, acquiredYmd: lot.acquiredYmd ?? null });

    // `matched` already has the closing quantity's sign (opposite the lot).
    // Adding it reduces the lot toward zero; subtracting it doubled leftovers.
    lot.qty += matched;
    remaining -= matched;
    if (Math.abs(lot.qty) < 1e-9) lots.shift();
  }

  return { gain, complete: true, matches };
}

export function fifoRealizedForClosingLeg(
  lots: FifoLot[],
  closeQty: number,
  closePerUnit: number,
): { gain: number; complete: boolean } {
  const { gain, complete } = fifoMatchClosingLeg(lots, closeQty, closePerUnit);
  return { gain, complete };
}

function termSplitFromMatches(
  matches: FifoMatch[],
  soldYmd: string,
): { holdingTerm: HoldingTerm; acquiredYmd: string | null; holdingDays: number | null; shortTerm: number; longTerm: number } {
  let shortTerm = 0;
  let longTerm = 0;
  let sawShort = false;
  let sawLong = false;
  let oldest: string | null = null;
  for (const match of matches) {
    const term = holdingTermForDates(match.acquiredYmd, soldYmd);
    if (term === "short") {
      shortTerm += match.gain;
      sawShort = true;
    } else if (term === "long") {
      longTerm += match.gain;
      sawLong = true;
    }
    if (match.acquiredYmd && (!oldest || match.acquiredYmd < oldest)) oldest = match.acquiredYmd;
  }
  const holdingTerm: HoldingTerm = sawShort && sawLong ? "unknown" : sawLong ? "long" : sawShort ? "short" : "unknown";
  const holdingDays =
    oldest != null
      ? Math.round((Date.parse(`${soldYmd}T12:00:00Z`) - Date.parse(`${oldest}T12:00:00Z`)) / 86_400_000)
      : null;
  return { holdingTerm, acquiredYmd: oldest, holdingDays, shortTerm, longTerm };
}

function signedColumnQuantity(
  quantity: number | null,
  instruction: string | null,
  positionEffect: string | null,
): number | null {
  if (quantity == null || !Number.isFinite(quantity) || quantity === 0) return null;
  if (quantity < 0) return quantity;
  const inst = (instruction ?? "").toUpperCase();
  if (inst.startsWith("SELL")) return -Math.abs(quantity);
  if (inst.startsWith("BUY")) return Math.abs(quantity);
  const effect = (positionEffect ?? "").toUpperCase();
  if (effect === "CLOSING") return -Math.abs(quantity);
  return Math.abs(quantity);
}

function fifoLotKey(accountId: string, symbol: string): string {
  return `${accountId}::${symbol}`;
}

function openingLotFromLeg(leg: SchwabTxnItem, acquiredYmd: string): FifoLot | null {
  const qty = legQty(leg);
  const perUnit = legPerUnit(leg);
  if (qty == null || perUnit == null || Math.abs(qty) < 1e-9) return null;
  return { qty, perUnit, acquiredYmd };
}

function tradedAtFromRaw(raw: SchwabTxnRaw): string | null {
  for (const candidate of [raw.time, raw.tradeDate]) {
    if (!candidate || candidate.trim().length <= 10) continue;
    const parsed = new Date(candidate);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return null;
}

function hasClosingLeg(raw: SchwabTxnRaw): boolean {
  return securityLegsOf(raw).some((leg) => (leg.positionEffect ?? "").toUpperCase() === "CLOSING");
}

/** Parse top-level gainLoss when Schwab provides it. */
export function parseRealizedGainFromRaw(raw: SchwabTxnRaw): number | null {
  const top = pickGainLoss(raw as SchwabTxnRaw & Record<string, unknown>);
  if (top != null) return top;
  if (!hasClosingLeg(raw)) return null;
  return null;
}

/** Load windowed realized trades; FIFO lots include history on or before `endYmd`. Exported for tests. */
export function loadRealizedTrades(
  db: Database.Database,
  flavor: FlavorId,
  startYmd: string,
  endYmd: string,
): { trades: RealizedTradeRow[]; ledgerComplete: boolean } {
  const flavorSql = accountsInFlavorWhereSql(flavor, "a");
  const rows = db
    .prepare(
      `
      SELECT b.id, b.account_id, b.trade_date, b.transaction_type, b.description, b.raw_json, b.symbol,
             b.position_effect, b.quantity, b.price, b.instruction, b.leg_count,
             json_extract(b.raw_json, '$.gainLoss') AS gain_loss,
             json_extract(b.raw_json, '$.time') AS trade_time,
             a.name AS account_name, a.nickname AS account_nickname, a.account_bucket AS account_bucket
      FROM broker_transactions b
      JOIN accounts a ON a.id = b.account_id
      WHERE b.trade_date <= @endYmd
        AND (b.transaction_type = 'TRADE' OR b.transaction_type IS NULL)
        AND ${flavorSql}
      ORDER BY b.trade_date ASC, b.id ASC
    `,
    )
    .all({ endYmd }) as Array<{
    id: string;
    account_id: string;
    trade_date: string;
    transaction_type: string | null;
    description: string | null;
    raw_json: string;
    symbol: string | null;
    position_effect: string | null;
    quantity: number | null;
    price: number | null;
    instruction: string | null;
    leg_count: number | null;
    gain_loss: number | null;
    trade_time: string | null;
    account_name: string;
    account_nickname: string | null;
    account_bucket: string | null;
  }>;

  const lots = new Map<string, FifoLot[]>();
  const trades: RealizedTradeRow[] = [];
  const purchases: WashSaleLotEvent[] = [];
  let ledgerComplete = true;
  let sawTradeInWindow = false;

  for (const row of rows) {
    const txType = (row.transaction_type ?? "").toUpperCase();
    if (txType && txType !== "TRADE") continue;

    const inWindow = row.trade_date >= startYmd && row.trade_date <= endYmd;
    if (inWindow) sawTradeInWindow = true;

    const signedQty = signedColumnQuantity(row.quantity, row.instruction, row.position_effect);
    const columnLeg =
      (row.leg_count == null || row.leg_count <= 1) &&
      row.symbol &&
      row.position_effect &&
      signedQty != null &&
      row.price != null
        ? ({
            instruction: row.instruction ?? undefined,
            positionEffect: row.position_effect,
            quantity: signedQty,
            amount: signedQty,
            price: row.price,
            cost: row.price * signedQty,
            instrument: { symbol: row.symbol },
          } satisfies SchwabTxnItem)
        : null;

    let raw: SchwabTxnRaw | null = null;
    if (!columnLeg) {
      try {
        raw = JSON.parse(row.raw_json) as SchwabTxnRaw;
      } catch {
        if (inWindow) ledgerComplete = false;
        continue;
      }
    }

    const scope = realizedGainScopeForAccount(row.account_name, row.account_nickname, row.account_bucket);
    const taxBucket = taxBucketFromAccount(row.account_name, row.account_nickname, row.account_bucket);
    const accountLabel = accountDisplayLabel(row.account_nickname, row.account_name);
    const tradedAt = raw
      ? tradedAtFromRaw(raw)
      : row.trade_time && row.trade_time.length > 10
        ? new Date(row.trade_time).toISOString()
        : null;

    const topGain = row.gain_loss != null && Number.isFinite(row.gain_loss)
      ? row.gain_loss
      : raw
        ? pickGainLoss(raw as SchwabTxnRaw & Record<string, unknown>)
        : null;
    const legs = columnLeg ? [columnLeg] : securityLegsOf(raw!);
    const fifoTradesForRow: RealizedTradeRow[] = [];

    // Always apply OPENING/CLOSING legs to the FIFO book, including trades before
    // the report window. Skipping out-of-window closes left stale lots in place and
    // attributed later round-trips to the wrong cost basis.
    for (const leg of legs) {
      const effect = (leg.positionEffect ?? "").toUpperCase();
      const sym = leg.instrument?.symbol?.trim();
      if (!sym) continue;

      const key = fifoLotKey(row.account_id, sym);
      if (effect === "OPENING") {
        const lot = openingLotFromLeg(leg, row.trade_date);
        if (lot) {
          const bucket = lots.get(key) ?? [];
          bucket.push(lot);
          lots.set(key, bucket);
          if (lot.qty > 0) {
            purchases.push({
              accountId: row.account_id,
              accountLabel,
              taxBucket,
              symbol: sym,
              tradeDate: row.trade_date,
              quantity: lot.qty,
            });
          }
        }
        continue;
      }

      if (effect !== "CLOSING") continue;

      const qty = legQty(leg);
      const perUnit = legPerUnit(leg);
      if (qty == null || perUnit == null) {
        if (inWindow) {
          ledgerComplete = false;
          fifoTradesForRow.push({
            id: `${row.id}:${sym}`,
            tradeDate: row.trade_date,
            tradedAt,
            accountId: row.account_id,
            accountLabel,
            scope,
            taxBucket,
            symbol: sym,
            description: row.description ?? ("description" in (leg.instrument ?? {}) ? (leg.instrument as { description?: string }).description ?? null : null),
            realizedDollars: null,
            acquiredYmd: null,
            holdingDays: null,
            holdingTerm: "unknown",
            shortTermDollars: null,
            longTermDollars: null,
            washSale: false,
            washSaleIra: false,
          });
        }
        continue;
      }

      const bucket = lots.get(key) ?? [];
      const workingLots = bucket.map((l) => ({ ...l }));
      const matched = fifoMatchClosingLeg(workingLots, qty, perUnit);
      lots.set(key, workingLots);

      if (!inWindow) continue;

      if (!matched.complete) ledgerComplete = false;
      const split = termSplitFromMatches(matched.matches, row.trade_date);

      fifoTradesForRow.push({
        id: `${row.id}:${sym}`,
        tradeDate: row.trade_date,
        tradedAt,
        accountId: row.account_id,
        accountLabel,
        scope,
        taxBucket,
        symbol: sym,
        description: row.description ?? ("description" in (leg.instrument ?? {}) ? (leg.instrument as { description?: string }).description ?? null : null),
        realizedDollars: matched.complete ? matched.gain : null,
        acquiredYmd: split.acquiredYmd,
        holdingDays: split.holdingDays,
        holdingTerm: split.holdingTerm,
        shortTermDollars: matched.complete ? split.shortTerm : null,
        longTermDollars: matched.complete ? split.longTerm : null,
        washSale: false,
        washSaleIra: false,
      });
    }

    if (topGain != null && inWindow && Math.abs(topGain) >= 1e-9) {
      const fifoHint = fifoTradesForRow[0];
      trades.push({
        id: row.id,
        tradeDate: row.trade_date,
        tradedAt,
        accountId: row.account_id,
        accountLabel,
        scope,
        taxBucket,
        symbol: row.symbol,
        description: row.description,
        realizedDollars: topGain,
        acquiredYmd: fifoHint?.acquiredYmd ?? null,
        holdingDays: fifoHint?.holdingDays ?? null,
        holdingTerm: fifoHint?.holdingTerm ?? "unknown",
        shortTermDollars: fifoHint?.shortTermDollars ?? null,
        longTermDollars: fifoHint?.longTermDollars ?? null,
        washSale: false,
        washSaleIra: false,
      });
      continue;
    }

    trades.push(...fifoTradesForRow);
  }

  if (!sawTradeInWindow) ledgerComplete = false;

  const washFlags = flagWashSales(
    trades.map((trade) => ({
      id: trade.id,
      accountId: trade.accountId,
      taxBucket: trade.taxBucket,
      symbol: trade.symbol,
      tradeDate: trade.tradeDate,
      realizedDollars: trade.realizedDollars,
    })),
    purchases,
  );
  const washById = new Map(washFlags.map((flag) => [flag.tradeId, flag]));
  for (const trade of trades) {
    const flag = washById.get(trade.id);
    if (!flag) continue;
    trade.washSale = true;
    trade.washSaleIra = flag.iraRepurchase;
  }

  trades.sort((a, b) => b.tradeDate.localeCompare(a.tradeDate) || b.id.localeCompare(a.id));
  return { trades, ledgerComplete };
}

export function computePeriodPct(start: number | null, end: number | null): number | null {
  if (start == null || end == null || !Number.isFinite(start) || !Number.isFinite(end) || start <= 0) return null;
  return ((end - start) / start) * 100;
}

export function computeVsBenchmark(portfolioPct: number | null, benchmarkPct: number | null): number | null {
  if (portfolioPct == null || benchmarkPct == null) return null;
  return Math.round((portfolioPct - benchmarkPct) * 100) / 100;
}

const PL_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export type PeriodPlBaseline = { kind: "period" } | { kind: "since"; baselineYmd: string };

/** Card title. A print on the anchor stays "Period P&L"; an older print is "since Mon D". */
export function periodPlTitle(baseline: PeriodPlBaseline, endYmd: string): string {
  if (baseline.kind !== "since") return "Period P&L";
  const [y, m, d] = baseline.baselineYmd.split("-").map(Number);
  const month = PL_MONTHS[(m ?? 0) - 1];
  if (!y || !month || !d) return "Period P&L";
  if (y !== Number(endYmd.slice(0, 4))) return `since ${month} ${d}, ${y}`;
  return `since ${month} ${d}`;
}

export function computePeriodPlFromSeries(
  series: PortfolioValuePoint[],
  startAnchorYmd: string,
  endYmd: string,
  sessionCashFlow = 0,
): {
  startValue: number | null;
  endValue: number | null;
  plDollars: number | null;
  plPct: number | null;
  baseline: PeriodPlBaseline;
} {
  const startPt = lastPointOnOrBefore(series, startAnchorYmd);
  const endPt = lastPointOnOrBefore(series, endYmd) ?? (series.length ? series[series.length - 1]! : null);
  const startDay = startPt ? portfolioAsOfIsoDate(startPt.asOf) : null;
  const baseline: PeriodPlBaseline =
    startDay != null && startDay < startAnchorYmd ? { kind: "since", baselineYmd: startDay } : { kind: "period" };

  const startValue = startPt?.totalMarketValue ?? null;
  const endValue = endPt?.totalMarketValue ?? null;

  if (startValue == null || endValue == null) {
    return { startValue, endValue, plDollars: null, plPct: null, baseline };
  }

  const plDollars = endValue - startValue - sessionCashFlow;
  const plPct = computePeriodPct(startValue, startValue + plDollars);
  return { startValue, endValue, plDollars, plPct, baseline };
}

export function computeBenchmarkPeriodPct(
  db: Database.Database,
  symbol: "SPY" | "QQQ",
  startAnchorYmd: string,
  endYmd: string,
): number | null {
  const startClose = closeOnOrBefore(db, symbol, startAnchorYmd);
  const endClose = closeOnOrBefore(db, symbol, endYmd);
  return computePeriodPct(startClose, endClose);
}


function sumScoped(trades: RealizedTradeRow[], pred: (trade: RealizedTradeRow) => boolean): number | null {
  return sumRealizedDollars(trades.filter(pred));
}

export function unrealizedTaxableLosses(db: Database.Database, flavor: FlavorId): number | null {
  const accounts = db
    .prepare(
      `SELECT id, name, nickname, account_bucket AS accountBucket FROM accounts WHERE id NOT LIKE 'demo_%'`,
    )
    .all() as Array<{ id: string; name: string; nickname: string | null; accountBucket: string | null }>;
  let loss = 0;
  let saw = false;
  for (const account of accounts) {
    if (taxBucketFromAccount(account.name, account.nickname, account.accountBucket) !== "taxable") continue;
    if (bucketFromAccount(account.name, account.nickname, account.accountBucket) !== "brokerage") continue;
    const snapshotId = latestSnapshotIdForAccount(db, account.id);
    if (!snapshotId) continue;
    const rows = db
      .prepare(
        `
        SELECT p.quantity, p.price, p.market_value AS marketValue, p.metadata_json AS metadataJson
        FROM positions p
        JOIN securities s ON s.id = p.security_id
        WHERE p.snapshot_id = ? AND s.security_type != 'cash'
      `,
      )
      .all(snapshotId) as Array<{
      quantity: number;
      price: number | null;
      marketValue: number | null;
      metadataJson: string | null;
    }>;
    for (const row of rows) {
      const mv = row.marketValue;
      if (mv == null || !Number.isFinite(mv) || row.price == null || !Number.isFinite(row.price)) continue;
      const cost = row.price * row.quantity;
      const pnl = mv - cost;
      if (pnl < 0) {
        loss += pnl;
        saw = true;
      }
    }
  }
  void flavor;
  return saw ? Math.round(loss * 100) / 100 : 0;
}

export function realizedTradesCsv(trades: RealizedTradeRow[]): string {
  const header = [
    "tradeDate",
    "account",
    "taxBucket",
    "symbol",
    "description",
    "realizedDollars",
    "holdingTerm",
    "holdingDays",
    "acquiredYmd",
    "shortTermDollars",
    "longTermDollars",
    "washSale",
    "washSaleIra",
  ];
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = [header.join(",")];
  for (const trade of trades) {
    lines.push(
      [
        trade.tradeDate,
        escape(trade.accountLabel),
        trade.taxBucket,
        trade.symbol ?? "",
        escape(trade.description ?? ""),
        trade.realizedDollars ?? "",
        trade.holdingTerm,
        trade.holdingDays ?? "",
        trade.acquiredYmd ?? "",
        trade.shortTermDollars ?? "",
        trade.longTermDollars ?? "",
        trade.washSale ? "1" : "0",
        trade.washSaleIra ? "1" : "0",
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

export function parseTaxYear(raw: string | null | undefined, now = new Date()): number | null {
  if (!raw?.trim()) return null;
  const year = Number(raw);
  const current = Number(nyYmd(now).slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > current) return null;
  return year;
}

export async function computePeriodReport(options: {
  period: PeriodKind;
  flavor?: FlavorId;
  db?: Database.Database;
  now?: Date;
  taxYear?: number | null;
}): Promise<PeriodReportResult> {
  const db = options.db ?? getDb();
  const flavor = options.flavor ?? "main";
  const now = options.now ?? new Date();
  let window = resolvePeriodWindow(options.period, now);
  if (options.taxYear != null) {
    const today = nyYmd(now);
    const currentYear = Number(today.slice(0, 4));
    const endYmd = options.taxYear === currentYear ? today : `${options.taxYear}-12-31`;
    window = {
      period: "ytd",
      startYmd: `${options.taxYear}-01-01`,
      endYmd,
      startAnchorYmd: `${options.taxYear - 1}-12-31`,
    };
  }

  const series = getGlanceAlignedPortfolioValueSeriesByBucket("combined", db, flavor);
  const latest = series.length ? series[series.length - 1]! : null;
  const netBalance = latest?.totalMarketValue ?? null;

  let sessionCashFlow: number | null = null;
  if (window.period === "daily") {
    sessionCashFlow = localSessionNetCashFlow(db, flavor, window.startYmd);
  }

  const { startValue, endValue, plDollars, plPct, baseline } = computePeriodPlFromSeries(
    series,
    window.startAnchorYmd,
    window.endYmd,
    sessionCashFlow ?? 0,
  );
  const plTitle = periodPlTitle(baseline, window.endYmd);

  const spyCached = closeOnOrBefore(db, "SPY", window.endYmd);
  const qqqCached = closeOnOrBefore(db, "QQQ", window.endYmd);
  if (spyCached == null || qqqCached == null) {
    try {
      await ensureBenchmarkHistory("SPY", window.endYmd);
      await ensureBenchmarkHistory("QQQ", window.endYmd);
    } catch {
      // Local realized / tax splits still render when Schwab benchmark history is unavailable.
    }
  }

  const spyPct = computeBenchmarkPeriodPct(db, "SPY", window.startAnchorYmd, window.endYmd);
  const qqqPct = computeBenchmarkPeriodPct(db, "QQQ", window.startAnchorYmd, window.endYmd);
  const portfolioPct = plPct;
  const vsSpy = computeVsBenchmark(portfolioPct, spyPct);
  const vsQqq = computeVsBenchmark(portfolioPct, qqqPct);

  const loaded = loadRealizedTrades(db, flavor, window.startYmd, window.endYmd);
  const ledgerComplete = loaded.ledgerComplete;
  let trades = loaded.trades;
  if (window.period === "weekly" || window.period === "monthly") {
    const weeks = window.period === "weekly" ? [futuresWeekContaining(now)] : rollingFuturesWeeks(now, 5);
    trades = trades.filter((trade) => tradeFallsInWeeks(trade, weeks));
  }
  const taxableTrades = trades.filter((trade) => trade.taxBucket === "taxable");
  const shelteredTrades = trades.filter((trade) => trade.taxBucket === "tax_sheltered");
  const realizedRaw = sumRealizedDollars(taxableTrades);
  const realizedDollars = realizedRaw != null ? realizedRaw : ledgerComplete ? 0 : null;
  const realizedTaxableDollars = realizedDollars;
  const shelteredRaw = sumRealizedDollars(shelteredTrades);
  const realizedShelteredDollars = shelteredRaw != null ? shelteredRaw : ledgerComplete ? 0 : null;
  const realizedShortTermDollars = taxableTrades.some((trade) => trade.shortTermDollars != null)
    ? Math.round(taxableTrades.reduce((sum, trade) => sum + (trade.shortTermDollars ?? 0), 0) * 100) / 100
    : sumScoped(taxableTrades, (trade) => trade.holdingTerm === "short");
  const realizedLongTermDollars = taxableTrades.some((trade) => trade.longTermDollars != null)
    ? Math.round(taxableTrades.reduce((sum, trade) => sum + (trade.longTermDollars ?? 0), 0) * 100) / 100
    : sumScoped(taxableTrades, (trade) => trade.holdingTerm === "long");
  const washSaleCount = trades.filter((trade) => trade.washSale).length;
  const unrealizedLosses = unrealizedTaxableLosses(db, flavor);
  const footnotes: string[] = [];
  if (window.period !== "daily") {
    footnotes.push(
      baseline.kind === "since"
        ? `No portfolio print on ${window.startAnchorYmd}. Change is since ${baseline.baselineYmd}; deposits and withdrawals are not stripped.`
        : "Period P&L is net liquidation change; deposits and withdrawals are not stripped.",
    );
  } else if (sessionCashFlow != null && Math.abs(sessionCashFlow) > 1e-6) {
    footnotes.push("Daily P&L excludes session cash flows (deposits and withdrawals).");
  }
  if (!ledgerComplete) {
    footnotes.push("Sync TRADE history on Connections for complete realized gains.");
  } else if (trades.some((t) => t.realizedDollars == null)) {
    footnotes.push(
      "Some closing trades lack opening history in the synced ledger; realized $ may be incomplete.",
    );
  }

  return {
    period: window.period,
    window,
    metrics: {
      netBalance,
      startValue,
      endValue,
      plDollars,
      plPct: plPct != null ? Math.round(plPct * 100) / 100 : null,
      sessionCashFlow,
      realizedDollars,
      realizedTaxableDollars,
      realizedShelteredDollars,
      realizedShortTermDollars,
      realizedLongTermDollars,
      washSaleCount,
      unrealizedTaxableLosses: unrealizedLosses,
      plTitle,
      vsSpy,
      vsQqq,
      portfolioPct: portfolioPct != null ? Math.round(portfolioPct * 100) / 100 : null,
      spyPct: spyPct != null ? Math.round(spyPct * 100) / 100 : null,
      qqqPct: qqqPct != null ? Math.round(qqqPct * 100) / 100 : null,
    },
    trades,
    tradeLedgerComplete: ledgerComplete,
    footnotes,
  };
}

export function taxYearsAvailable(now = new Date()): number[] {
  const current = Number(nyYmd(now).slice(0, 4));
  return [current - 1, current];
}

export function parsePeriodReportQuery(periodRaw: string | null | undefined): PeriodKind {
  if (!periodRaw?.trim()) return "daily";
  return parsePeriodKind(periodRaw) ?? "daily";
}

/** Session deposits/withdrawals from the local ledger. Reports must not wait on live Schwab. */
export function localSessionNetCashFlow(db: Database.Database, flavor: FlavorId, sessionYmd: string): number {
  const types = [...SCHWAB_CASH_FLOW_TRANSACTION_TYPES];
  const placeholders = types.map(() => "?").join(", ");
  const row = db
    .prepare(
      `
      SELECT COALESCE(SUM(b.net_amount), 0) AS total
      FROM broker_transactions b
      JOIN accounts a ON a.id = b.account_id
      WHERE b.trade_date = ?
        AND b.transaction_type IN (${placeholders})
        AND ${accountsInFlavorWhereSql(flavor, "a")}
    `,
    )
    .get(sessionYmd, ...types) as { total: number };
  return Number.isFinite(row.total) ? row.total : 0;
}
