/** Timeframe cards and window slices for the Performance page. Never fabricates a missing window. */

export const PERFORMANCE_RANGE_KEYS = ["1D", "5D", "1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "All"] as const;
export type PerformanceRangeKey = (typeof PERFORMANCE_RANGE_KEYS)[number];

export type PerformanceSeriesPoint = {
  date: string;
  portfolioPct: number;
  rawValue: number | null;
  benchmarks: Record<string, number | null>;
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

export function normalizePerformanceSeries(points: readonly PerformanceSeriesPoint[]): PerformanceSeriesPoint[] {
  const byDate = new Map<string, PerformanceSeriesPoint>();
  for (const point of points) {
    const date = (point.date ?? "").trim().slice(0, 10);
    if (!YMD.test(date)) continue;
    if (!Number.isFinite(point.portfolioPct)) continue;
    byDate.set(date, { ...point, date });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function lastPoint(points: readonly PerformanceSeriesPoint[]): PerformanceSeriesPoint | null {
  return points.length > 0 ? points[points.length - 1]! : null;
}

export function pointOnOrBefore(
  points: readonly PerformanceSeriesPoint[],
  ymd: string,
): PerformanceSeriesPoint | null {
  if (!YMD.test(ymd) || points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const date = points[mid]!.date;
    if (date <= ymd) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 0 ? points[best]! : null;
}

function lookbackStart(range: PerformanceRangeKey, asOf: string): string | null {
  if (range === "All") return null;
  if (range === "YTD") return `${asOf.slice(0, 4)}-01-01`;
  if (range === "1D") return addCalendarDays(asOf, -1);
  if (range === "5D") return addCalendarDays(asOf, -7);
  if (range === "1W") return addCalendarDays(asOf, -7);
  if (range === "1M") return addCalendarMonths(asOf, -1);
  if (range === "3M") return addCalendarMonths(asOf, -3);
  if (range === "6M") return addCalendarMonths(asOf, -6);
  if (range === "1Y") return addCalendarMonths(asOf, -12);
  if (range === "3Y") return addCalendarMonths(asOf, -36);
  if (range === "5Y") return addCalendarMonths(asOf, -60);
  return null;
}

/**
 * True when the tracked series reaches the start of `range`.
 * 1D needs two sessions. 5D needs six sessions. Longer windows need a print
 * on or before the calendar lookback (YTD uses the prior year-end).
 */
export function historyCoversRange(
  points: readonly PerformanceSeriesPoint[],
  range: PerformanceRangeKey,
  asOf?: string,
): boolean {
  const clean = normalizePerformanceSeries(points);
  if (clean.length < 2) return false;
  const end = lastPoint(clean)!;
  const asOfDate = asOf && YMD.test(asOf) ? asOf : end.date;
  const upTo = clean.filter((point) => point.date <= asOfDate);
  if (upTo.length < 2) return false;
  if (range === "All") return true;
  if (range === "1D") return upTo.length >= 2;
  if (range === "5D") return upTo.length >= 6;
  const start = lookbackStart(range, asOfDate);
  if (!start) return false;
  if (range === "YTD") {
    const priorYearEnd = addCalendarDays(start, -1);
    return priorYearEnd != null && upTo[0]!.date <= priorYearEnd;
  }
  return upTo[0]!.date <= start;
}

/** Inclusive window of tracked points. Empty when history does not cover the range. */
export function sliceSeriesForRange(
  points: readonly PerformanceSeriesPoint[],
  range: PerformanceRangeKey,
  asOf?: string,
): PerformanceSeriesPoint[] {
  const clean = normalizePerformanceSeries(points);
  if (!historyCoversRange(clean, range, asOf)) return [];
  const end = lastPoint(clean)!;
  const asOfDate = asOf && YMD.test(asOf) ? asOf : end.date;
  const upTo = clean.filter((point) => point.date <= asOfDate);

  if (range === "1D") return upTo.slice(-2);
  if (range === "5D") return upTo.slice(-6);
  if (range === "All") return upTo;

  if (range === "YTD") {
    const yearStart = `${asOfDate.slice(0, 4)}-01-01`;
    const prior = pointOnOrBefore(upTo, addCalendarDays(yearStart, -1) ?? yearStart);
    const inYear = upTo.filter((point) => point.date >= yearStart);
    if (prior && (inYear.length === 0 || inYear[0]!.date !== prior.date)) {
      return [prior, ...inYear];
    }
    return inYear;
  }

  const start = lookbackStart(range, asOfDate);
  if (!start) return upTo;
  const base = pointOnOrBefore(upTo, start);
  const after = upTo.filter((point) => point.date > (base?.date ?? start));
  if (base) return [base, ...after.filter((point) => point.date !== base.date)];
  return [];
}

export function rebasePct(pct: number, startPct: number): number | null {
  if (!Number.isFinite(pct) || !Number.isFinite(startPct)) return null;
  const startIndex = 1 + startPct / 100;
  if (!(startIndex > 0)) return null;
  return ((1 + pct / 100) / startIndex - 1) * 100;
}

export function windowReturnPct(slice: readonly PerformanceSeriesPoint[]): number | null {
  if (slice.length < 2) return null;
  const first = slice[0]!;
  const last = slice[slice.length - 1]!;
  if (first.rawValue != null && last.rawValue != null && first.rawValue > 0 && Number.isFinite(last.rawValue)) {
    return ((last.rawValue / first.rawValue) - 1) * 100;
  }
  return rebasePct(last.portfolioPct, first.portfolioPct);
}

export function windowDollarChange(slice: readonly PerformanceSeriesPoint[]): number | null {
  if (slice.length < 2) return null;
  const first = slice[0]!.rawValue;
  const last = slice[slice.length - 1]!.rawValue;
  if (first == null || last == null || !Number.isFinite(first) || !Number.isFinite(last)) return null;
  return last - first;
}

export function rangeReturnPct(
  points: readonly PerformanceSeriesPoint[],
  range: PerformanceRangeKey,
  asOf?: string,
): number | null {
  return windowReturnPct(sliceSeriesForRange(points, range, asOf));
}

export function allRangeReturns(
  points: readonly PerformanceSeriesPoint[],
  asOf?: string,
): Record<PerformanceRangeKey, number | null> {
  const out = {} as Record<PerformanceRangeKey, number | null>;
  for (const key of PERFORMANCE_RANGE_KEYS) out[key] = rangeReturnPct(points, key, asOf);
  return out;
}

/** Rebase every series in the window so the first print is 0%. Missing benchmarks stay null. */
export function rebaseWindowSeries(slice: readonly PerformanceSeriesPoint[]): PerformanceSeriesPoint[] {
  if (slice.length === 0) return [];
  const start = slice[0]!;
  return slice.map((point) => {
    const benchmarks: Record<string, number | null> = {};
    for (const [id, value] of Object.entries(point.benchmarks)) {
      const startBench = start.benchmarks[id];
      benchmarks[id] =
        value == null || startBench == null ? null : rebasePct(value, startBench);
    }
    const portfolioPct =
      start.rawValue != null && point.rawValue != null && start.rawValue > 0
        ? ((point.rawValue / start.rawValue) - 1) * 100
        : (rebasePct(point.portfolioPct, start.portfolioPct) ?? 0);
    return { ...point, portfolioPct, benchmarks };
  });
}
