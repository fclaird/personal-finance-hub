export const RANGE_KEYS = ["1D", "5D", "1M", "3M", "6M", "YTD", "1Y", "5Y", "All"] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];

export type PriceBar = {
  date: string;
  close: number;
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function parseYmdUtc(ymd: string): Date | null {
  if (!YMD.test(ymd)) return null;
  const t = Date.parse(`${ymd}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t) : null;
}

function formatYmdUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addCalendarMonths(ymd: string, months: number): string | null {
  const d = parseYmdUtc(ymd);
  if (!d) return null;
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + months;
  const day = d.getUTCDate();
  const shifted = new Date(Date.UTC(year, month, 1, 12));
  const lastDay = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 0, 12)).getUTCDate();
  shifted.setUTCDate(Math.min(day, lastDay));
  return formatYmdUtc(shifted);
}

function addCalendarDays(ymd: string, days: number): string | null {
  const d = parseYmdUtc(ymd);
  if (!d) return null;
  d.setUTCDate(d.getUTCDate() + days);
  return formatYmdUtc(d);
}

/** Bars with a finite positive close, sorted by date ascending. Duplicate dates keep the last print. */
export function normalizePriceBars(bars: readonly PriceBar[]): PriceBar[] {
  const byDate = new Map<string, number>();
  for (const bar of bars) {
    const date = (bar.date ?? "").trim().slice(0, 10);
    if (!YMD.test(date)) continue;
    if (typeof bar.close !== "number" || !Number.isFinite(bar.close) || !(bar.close > 0)) continue;
    byDate.set(date, bar.close);
  }
  return [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, close]) => ({ date, close }));
}

function lastBar(bars: readonly PriceBar[]): PriceBar | null {
  return bars.length > 0 ? bars[bars.length - 1]! : null;
}

/** Last bar whose date is on or before `ymd`. */
export function barOnOrBefore(bars: readonly PriceBar[], ymd: string): PriceBar | null {
  if (!YMD.test(ymd) || bars.length === 0) return null;
  let lo = 0;
  let hi = bars.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const date = bars[mid]!.date;
    if (date <= ymd) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 0 ? bars[best]! : null;
}

function lookbackStart(range: RangeKey, asOf: string, bars: readonly PriceBar[]): string | null {
  if (range === "All") return bars[0]?.date ?? null;
  if (range === "YTD") return `${asOf.slice(0, 4)}-01-01`;
  if (range === "1D") return addCalendarDays(asOf, -1);
  if (range === "5D") return addCalendarDays(asOf, -7);
  if (range === "1M") return addCalendarMonths(asOf, -1);
  if (range === "3M") return addCalendarMonths(asOf, -3);
  if (range === "6M") return addCalendarMonths(asOf, -6);
  if (range === "1Y") return addCalendarMonths(asOf, -12);
  if (range === "5Y") return addCalendarMonths(asOf, -60);
  return null;
}

/**
 * Inclusive window of daily closes for a range card / area chart.
 * 1D uses the last two sessions when they exist. Other ranges start at the
 * last close on or before the calendar lookback (YTD uses the prior year-end).
 */
export function sliceBarsForRange(bars: readonly PriceBar[], range: RangeKey, asOf?: string): PriceBar[] {
  const clean = normalizePriceBars(bars);
  if (clean.length === 0) return [];
  const end = lastBar(clean)!;
  const asOfDate = asOf && YMD.test(asOf) ? asOf : end.date;
  const upTo = clean.filter((bar) => bar.date <= asOfDate);
  if (upTo.length === 0) return [];

  if (range === "1D") return upTo.slice(-2);
  if (range === "5D") return upTo.slice(-6);
  if (range === "All") return upTo;

  if (range === "YTD") {
    const yearStart = `${asOfDate.slice(0, 4)}-01-01`;
    const prior = barOnOrBefore(upTo, addCalendarDays(yearStart, -1) ?? yearStart);
    const inYear = upTo.filter((bar) => bar.date >= yearStart);
    if (prior && (inYear.length === 0 || inYear[0]!.date !== prior.date)) {
      return [prior, ...inYear];
    }
    return inYear.length > 0 ? inYear : upTo.slice(-1);
  }

  const start = lookbackStart(range, asOfDate, upTo);
  if (!start) return upTo;
  const base = barOnOrBefore(upTo, start);
  const after = upTo.filter((bar) => bar.date > (base?.date ?? start));
  if (base) return [base, ...after.filter((bar) => bar.date !== base.date)];
  return upTo.filter((bar) => bar.date >= start);
}

/** Percent return from the first close in the range window to the last. Null when the window is too short. */
export function rangeReturnPct(bars: readonly PriceBar[], range: RangeKey, asOf?: string): number | null {
  const slice = sliceBarsForRange(bars, range, asOf);
  if (slice.length < 2) return null;
  const first = slice[0]!.close;
  const last = slice[slice.length - 1]!.close;
  if (!(first > 0) || !Number.isFinite(last)) return null;
  return ((last / first) - 1) * 100;
}

export function allRangeReturns(
  bars: readonly PriceBar[],
  asOf?: string,
): Record<RangeKey, number | null> {
  const out = {} as Record<RangeKey, number | null>;
  for (const key of RANGE_KEYS) out[key] = rangeReturnPct(bars, key, asOf);
  return out;
}

/** 30-session average volume, excluding the latest bar when there are enough prints. */
export function averageVolume30d(volumes: readonly (number | null | undefined)[]): number | null {
  const clean = volumes.filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0);
  if (clean.length === 0) return null;
  const window = clean.length > 30 ? clean.slice(-31, -1) : clean.slice(-30);
  if (window.length === 0) return null;
  const sum = window.reduce((acc, v) => acc + v, 0);
  return sum / window.length;
}
