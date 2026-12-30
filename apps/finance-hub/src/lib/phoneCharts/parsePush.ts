import { parseDrawingDocument, type Drawing } from "@/lib/charts/drawings";
import type { ChartCandle } from "@/lib/charts/types";

import {
  capBars,
  isSizeBucket,
  PHONE_INTERVALS,
  PHONE_SYMBOL_CAP,
  phoneSymbol,
  type PhoneBookRow,
  type PhoneCandleBook,
  type PhoneCatalyst,
  type PhoneInterval,
  type PhoneCost,
  type PhoneDrawingBook,
  type PhoneLine,
  type PhoneMaLine,
  type PhoneMaRibbon,
  type PhonePerfPeriod,
  type PhonePerfPoint,
  type PhonePerfSlice,
  type PhonePatternAlert,
  type PhonePerformance,
  type PhonePosture,
  type PhonePush,
  type PhoneQuote,
  type PhoneSnapshot,
  PHONE_PERF_PERIODS,
  PHONE_PERF_POINT_CAP,
} from "@/lib/phoneCharts/protocol";
import { parsePhoneIchimoku } from "@/lib/phoneCharts/ichimoku";
import { phoneQuoteTimeIso } from "@/lib/phoneCharts/quoteTime";

const SENSITIVE_KEYS = new Set([
  "quantity",
  "quantities",
  "qty",
  "contracts",
  "count",
  "counts",
  "dollars",
  "dollar",
  "marketvalue",
  "spotmarketvalue",
  "syntheticmarketvalue",
  "account",
  "accountid",
  "accountnumber",
  "acct",
  "shares",
  "notional",
  "account_id",
  "balance",
  "balances",
  "cashusd",
  "networth",
]);

export function findSensitiveKey(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findSensitiveKey(item);
      if (found) return found;
    }
    return null;
  }
  if (!value || typeof value !== "object") return null;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase().replace(/[\s-]/g, ""))) return key;
    const found = findSensitiveKey(child);
    if (found) return found;
  }
  return null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseBar(raw: unknown, interval: PhoneInterval): ChartCandle | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const open = num(row.open);
  const high = num(row.high);
  const low = num(row.low);
  const close = num(row.close);
  if (open == null || high == null || low == null || close == null) return null;
  const volume = num(row.volume) ?? 0;
  const calendar = interval === "1d" || interval === "1wk" || interval === "1mo";
  if (calendar) {
    if (typeof row.time !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.time)) return null;
    return { time: row.time, open, high, low, close, volume };
  }
  if (typeof row.time !== "number" || !Number.isFinite(row.time)) return null;
  return { time: row.time, open, high, low, close, volume };
}

function price(value: unknown): number | null {
  const n = num(value);
  return n != null && n > 0 ? n : null;
}

function parseQuotes(raw: unknown): Record<string, PhoneQuote> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, PhoneQuote> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const symbol = phoneSymbol(key);
    if (!symbol || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const row = value as Record<string, unknown>;
    if (typeof row.updatedAt !== "string" || !Number.isFinite(Date.parse(row.updatedAt))) continue;
    const priceTime = phoneQuoteTimeIso(row.priceTime);
    const extendedPriceTime = phoneQuoteTimeIso(row.extendedPriceTime);
    out[symbol] = {
      mark: price(row.mark),
      last: price(row.last),
      close: price(row.close),
      change: num(row.change),
      changePercent: num(row.changePercent),
      extendedPrice: price(row.extendedPrice),
      ...(priceTime ? { priceTime } : {}),
      ...(extendedPriceTime ? { extendedPriceTime } : {}),
      updatedAt: row.updatedAt,
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function parsePhonePush(raw: unknown): PhonePush | null {
  if (findSensitiveKey(raw)) return null;
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  const snap = body.snapshot;
  if (!snap || typeof snap !== "object") return null;
  const snapshotRaw = snap as Record<string, unknown>;
  if (typeof snapshotRaw.asOf !== "string" || !Number.isFinite(Date.parse(snapshotRaw.asOf))) return null;
  if (!Array.isArray(snapshotRaw.book) || !Array.isArray(snapshotRaw.watchlist)) return null;

  const book: PhoneBookRow[] = [];
  for (const item of snapshotRaw.book.slice(0, PHONE_SYMBOL_CAP)) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const symbol = typeof row.symbol === "string" ? phoneSymbol(row.symbol) : null;
    if (!symbol || typeof row.bucket !== "string" || !isSizeBucket(row.bucket) || !Array.isArray(row.lines)) return null;
    const lines: PhoneLine[] = [];
    for (const lineRaw of row.lines.slice(0, 80)) {
      if (!lineRaw || typeof lineRaw !== "object") return null;
      const line = lineRaw as Record<string, unknown>;
      const price = num(line.price);
      const right = line.right === "C" || line.right === "P" ? line.right : null;
      const side = line.side === "long" || line.side === "short" ? line.side : null;
      if (price == null || !(price > 0) || right == null || side == null) return null;
      const expiration =
        typeof line.expiration === "string" && /^\d{4}-\d{2}-\d{2}$/.test(line.expiration) ? line.expiration : undefined;
      lines.push(expiration ? { price, right, side, expiration } : { price, right, side });
    }
    let share: number | undefined;
    if (row.share != null) {
      share = num(row.share) ?? undefined;
      if (share == null || share < 0) return null;
    }
    let cost: PhoneCost | undefined;
    if (row.cost != null) {
      if (typeof row.cost !== "object") return null;
      const price = num((row.cost as Record<string, unknown>).price);
      if (price == null || !(price > 0)) return null;
      cost = { price };
    }
    let netDelta: number | undefined;
    if (row.netDelta != null) {
      netDelta = num(row.netDelta) ?? undefined;
      if (netDelta == null) return null;
    }
    book.push({
      symbol,
      bucket: row.bucket,
      lines,
      ...(share != null ? { share } : {}),
      ...(cost ? { cost } : {}),
      ...(netDelta != null ? { netDelta } : {}),
    });
  }

  const watchlist: string[] = [];
  for (const item of snapshotRaw.watchlist.slice(0, PHONE_SYMBOL_CAP)) {
    if (typeof item !== "string") return null;
    const symbol = phoneSymbol(item);
    if (!symbol || watchlist.includes(symbol)) continue;
    watchlist.push(symbol);
  }

  const snapshot: PhoneSnapshot = { asOf: snapshotRaw.asOf, book, watchlist };
  const quotes = parseQuotes(snapshotRaw.quotes);
  if (quotes) snapshot.quotes = quotes;
  const catalysts = parsePhoneCatalysts(snapshotRaw.catalysts);
  if (catalysts) snapshot.catalysts = catalysts;
  const posture = parsePhonePosture(snapshotRaw.posture);
  if (posture) snapshot.posture = posture;
  const candles: PhoneCandleBook = {};
  const candleRaw = body.candles && typeof body.candles === "object" ? (body.candles as Record<string, unknown>) : {};
  const symbols = Object.keys(candleRaw).slice(0, PHONE_SYMBOL_CAP);
  for (const key of symbols) {
    const symbol = phoneSymbol(key);
    const entry = candleRaw[key];
    if (!symbol || !entry || typeof entry !== "object") continue;
    const series: Partial<Record<PhoneInterval, { asOf: string; bars: ChartCandle[] }>> = {};
    for (const interval of PHONE_INTERVALS) {
      const slot = (entry as Record<string, unknown>)[interval];
      if (!slot || typeof slot !== "object") continue;
      const row = slot as Record<string, unknown>;
      if (typeof row.asOf !== "string" || !Number.isFinite(Date.parse(row.asOf)) || !Array.isArray(row.bars)) continue;
      const bars = capBars(
        row.bars.map((bar) => parseBar(bar, interval)).filter((bar): bar is ChartCandle => bar != null),
        interval,
      );
      if (bars.length === 0) continue;
      series[interval] = { asOf: row.asOf, bars };
    }
    if (Object.keys(series).length > 0) candles[symbol] = series;
  }
  const ma = parseMa(body.ma);
  const ichimoku = parsePhoneIchimoku(body.ichimoku);
  const performance = parsePhonePerformance(body.performance);
  const alerts = parsePhonePatternAlerts(body.alerts);
  return {
    snapshot,
    candles,
    drawings: parseDrawings(body.drawings),
    ...(ma ? { ma } : {}),
    ...(ichimoku ? { ichimoku } : {}),
    ...(performance ? { performance } : {}),
    ...(alerts ? { alerts } : {}),
  };
}

function pctField(value: unknown): number | null {
  const n = num(value);
  if (n == null || n < 0 || n > 100) return null;
  return Math.round(n * 10) / 10;
}

export function parsePhoneCatalysts(raw: unknown): PhoneCatalyst[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PhoneCatalyst[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 16)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const symbol = typeof row.symbol === "string" ? phoneSymbol(row.symbol) : null;
    const date = typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : null;
    if (!symbol || !date) continue;
    const key = `${symbol}:${date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const timingRaw = typeof row.timing === "string" ? row.timing.trim().toUpperCase() : "";
    const timing = timingRaw === "BMO" || timingRaw === "AMC" || timingRaw === "DMH" ? timingRaw : undefined;
    out.push(timing ? { symbol, date, timing } : { symbol, date });
  }
  return out.length > 0 ? out : undefined;
}

export function parsePhonePosture(raw: unknown): PhonePosture | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const row = raw as Record<string, unknown>;
  const liquidCashPct = pctField(row.liquidCashPct);
  const top3ConcentrationPct = pctField(row.top3ConcentrationPct);
  const equitiesPct = pctField(row.equitiesPct);
  const cashPct = pctField(row.cashPct);
  const retirementPct = pctField(row.retirementPct);
  const plan529Pct = pctField(row.plan529Pct);
  if (
    liquidCashPct == null ||
    top3ConcentrationPct == null ||
    equitiesPct == null ||
    cashPct == null ||
    retirementPct == null ||
    plan529Pct == null
  ) {
    return undefined;
  }
  const posture: PhonePosture = {
    liquidCashPct,
    top3ConcentrationPct,
    equitiesPct,
    cashPct,
    retirementPct,
    plan529Pct,
  };
  if (row.realEstatePct != null) {
    const realEstatePct = pctField(row.realEstatePct);
    if (realEstatePct == null) return undefined;
    posture.realEstatePct = realEstatePct;
  }
  return posture;
}

export function parsePhonePatternAlerts(raw: unknown): PhonePatternAlert[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PhonePatternAlert[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const symbol = typeof row.symbol === "string" ? phoneSymbol(row.symbol) : null;
    const interval = row.interval === "1wk" ? "1wk" : row.interval === "1d" ? "1d" : null;
    const patternId = typeof row.patternId === "string" && row.patternId.trim() ? row.patternId.trim() : null;
    const breakout = num(row.breakout);
    const target = num(row.target);
    const targetPct = num(row.targetPct);
    const invalidation = num(row.invalidation);
    if (!symbol || !interval || !patternId || breakout == null || target == null || targetPct == null || invalidation == null) {
      continue;
    }
    out.push({
      patternId,
      symbol,
      interval,
      kind: typeof row.kind === "string" ? row.kind : "",
      formation: typeof row.formation === "string" ? row.formation : "",
      status: typeof row.status === "string" ? row.status : "",
      direction: typeof row.direction === "string" ? row.direction : "",
      breakout,
      target,
      targetPct,
      invalidation,
    });
  }
  return out.length > 0 ? out : undefined;
}

function parsePerfPoint(raw: unknown): PhonePerfPoint | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.t !== "string" || !Number.isFinite(Date.parse(row.t))) return null;
  const pct = num(row.pct);
  if (pct == null) return null;
  const spyPct = num(row.spyPct);
  return spyPct == null ? { t: row.t, pct } : { t: row.t, pct, spyPct };
}

function parsePerfSlice(raw: unknown): PhonePerfSlice | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const returnPct = row.returnPct == null ? null : num(row.returnPct);
  const spyReturnPct = row.spyReturnPct == null ? null : num(row.spyReturnPct);
  if (row.returnPct != null && returnPct == null) return null;
  if (row.spyReturnPct != null && spyReturnPct == null) return null;
  if (!Array.isArray(row.points)) return null;
  const points: PhonePerfPoint[] = [];
  for (const item of row.points.slice(0, PHONE_PERF_POINT_CAP)) {
    const point = parsePerfPoint(item);
    if (point) points.push(point);
  }
  return { returnPct, spyReturnPct, points };
}

/** Optional indexed performance. A bad block is dropped so older phones still render. */
export function parsePhonePerformance(raw: unknown): PhonePerformance | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.asOf !== "string" || !Number.isFinite(Date.parse(row.asOf))) return null;
  if (!row.periods || typeof row.periods !== "object" || Array.isArray(row.periods)) return null;
  const periods: Partial<Record<PhonePerfPeriod, PhonePerfSlice>> = {};
  const source = row.periods as Record<string, unknown>;
  for (const period of PHONE_PERF_PERIODS) {
    const slice = parsePerfSlice(source[period]);
    if (slice) periods[period] = slice;
  }
  if (Object.keys(periods).length === 0) return null;
  return { asOf: row.asOf, periods };
}

function parseDrawings(raw: unknown): PhoneDrawingBook {
  const out: PhoneDrawingBook = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const keys = Object.keys(raw as object).slice(0, PHONE_SYMBOL_CAP);
  for (const key of keys) {
    const symbol = phoneSymbol(key);
    const rows = (raw as Record<string, unknown>)[key];
    if (!symbol || !Array.isArray(rows)) continue;
    const kept: Drawing[] = [];
    for (const item of rows.slice(0, 200)) {
      const doc = parseDrawingDocument({ version: 1, locked: false, hidden: false, drawings: [item] });
      const drawing = doc?.drawings[0];
      if (drawing) kept.push(drawing);
    }
    if (kept.length > 0) out[symbol] = kept;
  }
  return out;
}

function parseMa(raw: unknown): PhoneMaRibbon | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.visible !== "boolean" || !Array.isArray(row.lines)) return null;
  const lines: PhoneMaLine[] = [];
  for (const item of row.lines.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const line = item as Record<string, unknown>;
    const period = num(line.period);
    const width = line.width === 1 || line.width === 2 || line.width === 3 || line.width === 4 ? line.width : null;
    const color = typeof line.color === "string" && /^#[0-9a-fA-F]{6}$/.test(line.color) ? line.color : null;
    const type = line.type === "ema" || line.type === "sma" ? line.type : null;
    const basis = line.basis === "day" || line.basis === "week" || line.basis === "bar" ? line.basis : "bar";
    if (period == null || !Number.isInteger(period) || period < 1 || period > 400) continue;
    if (width == null || !color || !type || typeof line.visible !== "boolean") continue;
    lines.push({ period, type, basis, color, width, visible: line.visible });
  }
  if (lines.length === 0) return null;
  return { visible: row.visible, lines };
}
