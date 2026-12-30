import type { Drawing } from "@/lib/charts/drawings";
import type { ChartCandle } from "@/lib/charts/types";
import { SIZE_BUCKETS, type SizeBucket } from "@/lib/charts/symbolList";

/** Timeframes the phone chart offers. 15m stays on the desktop chart only. */
export const PHONE_INTERVALS = ["5m", "60m", "1d", "1wk", "1mo"] as const;
export type PhoneInterval = (typeof PHONE_INTERVALS)[number];

export type PhoneLine = {
  price: number;
  right: "C" | "P";
  side: "long" | "short";
  /** Contract expiry `YYYY-MM-DD`. Omitted on older bundles. Not a quantity or dollar amount. */
  expiration?: string;
};

/** Upcoming book earnings. Dates and symbols only. */
export type PhoneCatalyst = {
  symbol: string;
  date: string;
  timing?: string;
};

/**
 * Household posture as percentages only (0–100).
 * No dollar balances, share counts, quantities, or account ids.
 */
export type PhonePosture = {
  liquidCashPct: number;
  top3ConcentrationPct: number;
  equitiesPct: number;
  cashPct: number;
  retirementPct: number;
  plan529Pct: number;
  /** Present only when every active property has an official value. */
  realEstatePct?: number;
};

export type PhoneCost = {
  price: number;
};

export type PhoneBookRow = {
  symbol: string;
  bucket: SizeBucket;
  /**
   * Fraction of absolute book exposure, 0.15 meaning 15%.
   * Omitted on bundles pushed before size ranking. Not a share count or a dollar amount.
   */
  share?: number;
  lines: PhoneLine[];
  /** Average cost for the stock. Price only — share count stays off the phone. */
  cost?: PhoneCost;
  /**
   * Net position delta in share-equivalents: held shares plus option deltas × multiplier × quantity.
   * Omitted on bundles pushed before this field. Not a dollar amount.
   */
  netDelta?: number;
};

/**
 * Live quote for one symbol. `mark` is the Schwab mark (last when mark is absent).
 * `changePercent` is the broker fraction (0.01 = 1%), matching POST /api/quotes.
 * `extendedPrice` is the extended-hours print used by the chart line.
 * `priceTime` is the ISO clock of mark/last. `extendedPriceTime` is the ISO clock of the extended print.
 * Bundles pushed before those clocks omit the fields. No counts, quantities, or account ids.
 */
export type PhoneQuote = {
  mark: number | null;
  last: number | null;
  close: number | null;
  change: number | null;
  changePercent: number | null;
  extendedPrice: number | null;
  /** ISO time of `mark`, or of `last` when mark is absent. Omitted on older bundles. */
  priceTime?: string | null;
  /** ISO time of `extendedPrice`. Omitted on older bundles. */
  extendedPriceTime?: string | null;
  updatedAt: string;
};

/** Book, watchlist, strike sides, average cost, optional net delta, and live quotes. No dollar amounts, quantities, or account ids. */
export type PhoneSnapshot = {
  asOf: string;
  book: PhoneBookRow[];
  watchlist: string[];
  quotes?: Record<string, PhoneQuote>;
  /** Held equities and option underlyings with earnings in the next 14 days. */
  catalysts?: PhoneCatalyst[];
  /** Percentage-only household posture. Omitted on older bundles. */
  posture?: PhonePosture;
};

export type PhoneSeries = {
  asOf: string;
  bars: ChartCandle[];
};

export type PhoneCandleBook = Partial<Record<string, Partial<Record<PhoneInterval, PhoneSeries>>>>;

/** Desktop chart drawings, keyed by symbol. Prices and times only. */
export type PhoneDrawingBook = Record<string, Drawing[]>;

export type PhoneMaLine = {
  period: number;
  type: "sma" | "ema";
  basis: "bar" | "day" | "week";
  color: string;
  width: 1 | 2 | 3 | 4;
  visible: boolean;
};

/** The desktop moving-average ribbon. Omitted until the Charts page has saved settings. */
export type PhoneMaRibbon = {
  visible: boolean;
  lines: PhoneMaLine[];
};

export type PhoneLineWidth = 1 | 2 | 3 | 4;

/**
 * Desktop Ichimoku periods, line visibility, and colors.
 * Omitted until the Charts page has saved settings. Older bundles leave this off.
 */
export type PhoneIchimoku = {
  visible: boolean;
  conversion: number;
  base: number;
  span: number;
  displacement: number;
  width: PhoneLineWidth;
  conversionColor: string;
  baseColor: string;
  spanAColor: string;
  spanBColor: string;
  laggingColor: string;
  conversionVisible: boolean;
  baseVisible: boolean;
  spanAVisible: boolean;
  spanBVisible: boolean;
  laggingVisible: boolean;
  cloudVisible: boolean;
  conversionWidth: PhoneLineWidth;
  baseWidth: PhoneLineWidth;
  spanAWidth: PhoneLineWidth;
  spanBWidth: PhoneLineWidth;
  laggingWidth: PhoneLineWidth;
};

/** Indexed portfolio periods the phone Brief screen offers. */
export const PHONE_PERF_PERIODS = ["1D", "1W", "1M", "1Y"] as const;
export type PhonePerfPeriod = (typeof PHONE_PERF_PERIODS)[number];

/** Compact indexed point. `pct` / `spyPct` are percent return from the period start. */
export type PhonePerfPoint = {
  t: string;
  pct: number;
  spyPct?: number;
};

export type PhonePerfSlice = {
  returnPct: number | null;
  spyReturnPct: number | null;
  points: PhonePerfPoint[];
};

/**
 * Net portfolio performance as percentages and indexed curves only.
 * No dollar totals, share counts, or account ids. Omitted on older bundles.
 */
export type PhonePerformance = {
  asOf: string;
  periods: Partial<Record<PhonePerfPeriod, PhonePerfSlice>>;
};

/** Compact Book pattern alert. Prices and percents only — no balances, share counts, or account ids. */
export type PhonePatternAlert = {
  patternId: string;
  symbol: string;
  interval: "1d" | "1wk";
  kind: string;
  formation: string;
  status: string;
  direction: string;
  breakout: number;
  target: number;
  targetPct: number;
  invalidation: number;
};

export type PhonePush = {
  snapshot: PhoneSnapshot;
  candles: PhoneCandleBook;
  drawings?: PhoneDrawingBook;
  ma?: PhoneMaRibbon;
  ichimoku?: PhoneIchimoku;
  performance?: PhonePerformance;
  alerts?: PhonePatternAlert[];
};

const PERF_PERIOD_SET = new Set<string>(PHONE_PERF_PERIODS);

export function isPhonePerfPeriod(value: string): value is PhonePerfPeriod {
  return PERF_PERIOD_SET.has(value);
}

/** Keep each period series short enough for one KV bundle. */
export const PHONE_PERF_POINT_CAP = 80;

/** Recent bars only. Long enough for a 200-period average, short enough for one KV value. */
export const PHONE_BAR_CAP: Record<PhoneInterval, number> = {
  "5m": 800,
  "60m": 900,
  "1d": 1200,
  "1wk": 520,
  "1mo": 240,
};

/** Book names first, then the watchlist, so a wide book does not drag every ticker. */
export const PHONE_SYMBOL_CAP = 40;

const INTERVAL_SET = new Set<string>(PHONE_INTERVALS);
const BUCKET_SET = new Set<string>(SIZE_BUCKETS);

export function isPhoneInterval(value: string): value is PhoneInterval {
  return INTERVAL_SET.has(value);
}

export function isSizeBucket(value: string): value is SizeBucket {
  return BUCKET_SET.has(value);
}

/**
 * How long a pushed series may be used before the phone asks Yahoo.
 * Daily and weekly allow a weekend and a holiday without a fresh sync.
 */
export const PHONE_STALE_MS: Record<PhoneInterval, number> = {
  "5m": 15 * 60 * 1000,
  "60m": 2 * 60 * 60 * 1000,
  "1d": 36 * 60 * 60 * 1000,
  "1wk": 8 * 24 * 60 * 60 * 1000,
  "1mo": 35 * 24 * 60 * 60 * 1000,
};

/** Yahoo responses are reused for a minute and a half, inside the 1–2 minute window. */
export const YAHOO_CACHE_MS = 90 * 1000;

/** Do not rewrite a Yahoo KV value until it is this old. */
export const YAHOO_KV_WRITE_MS = 6 * 60 * 60 * 1000;

/** Isolate cache for a live `/api/brief` read. */
export const BRIEF_CACHE_MS = 5 * 60 * 1000;

/** Do not rewrite a brief KV value until it is this old. */
export const BRIEF_KV_WRITE_MS = YAHOO_KV_WRITE_MS;

const SYMBOL_RE = /^[A-Z][A-Z0-9.\-]{0,14}$/;

export function phoneSymbol(raw: string): string | null {
  const symbol = raw.trim().toUpperCase();
  if (!SYMBOL_RE.test(symbol) || symbol === "CASH" || symbol === "UNKNOWN") return null;
  return symbol;
}

export function capBars(bars: readonly ChartCandle[], interval: PhoneInterval): ChartCandle[] {
  const cap = PHONE_BAR_CAP[interval];
  const clean = bars.filter(
    (bar) =>
      [bar.open, bar.high, bar.low, bar.close, bar.volume].every((value) => typeof value === "number" && Number.isFinite(value)) &&
      (typeof bar.time === "number" || (typeof bar.time === "string" && /^\d{4}-\d{2}-\d{2}$/.test(bar.time))),
  );
  return clean.length > cap ? clean.slice(clean.length - cap) : clean;
}
