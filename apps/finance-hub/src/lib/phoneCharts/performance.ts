import type Database from "better-sqlite3";

import {
  filterSeriesFromBaseline,
  getGlanceAlignedPortfolioValueSeriesByBucket,
  mainBookSnapshotRows,
  mergeMissingSnapshotDays,
  resolvePerformanceTrackingBaselineYmd,
} from "@/lib/analytics/glanceAlignedPerformance";
import { getUnderlyingExposureByBucket, rollupExposureBuckets } from "@/lib/analytics/optionsExposure";
import type { DataMode } from "@/lib/dataMode";
import type { FlavorId } from "@/lib/flavor";
import { timeframeToCutoffIso } from "@/lib/portfolio/performanceWindow";
import {
  chartDataFromDenseSeries,
  collapseToTradingDays,
  extendChartDataThroughNow,
  getCachedBenchmarkSeriesLocal,
  portfolioAsOfIsoDate,
  type PerformanceHistoryChartRow,
} from "@/lib/portfolio/snapshots";
import { portfolioPctFromMarkedValues } from "@/lib/terminal/portfolioDayMove";

import {
  PHONE_PERF_PERIODS,
  PHONE_PERF_POINT_CAP,
  phoneSymbol,
  type PhonePerfPeriod,
  type PhonePerfPoint,
  type PhonePerfSlice,
  type PhonePerformance,
  type PhoneQuote,
  type PhoneSnapshot,
} from "@/lib/phoneCharts/protocol";

function roundPct(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function finitePct(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) ? roundPct(value) : null;
}

/** Evenly spaced points, always keeping the first and last print. */
export function downsamplePerfPoints(points: readonly PhonePerfPoint[], cap = PHONE_PERF_POINT_CAP): PhonePerfPoint[] {
  if (points.length <= cap) return points.slice();
  if (cap <= 1) return points.length > 0 ? [points[points.length - 1]!] : [];
  const out: PhonePerfPoint[] = [];
  const last = points.length - 1;
  let prev = -1;
  for (let i = 0; i < cap; i++) {
    const index = i === cap - 1 ? last : Math.round((i * last) / (cap - 1));
    if (index === prev) continue;
    out.push(points[index]!);
    prev = index;
  }
  return out;
}

function pointTime(row: PerformanceHistoryChartRow): string {
  if (Number.isFinite(row.x_ms)) return new Date(row.x_ms).toISOString();
  return `${row.date}T20:00:00.000Z`;
}

/** Rebase a history window so the first print is 0%. Dollar values stay off the result. */
export function sliceFromChartRows(rows: readonly PerformanceHistoryChartRow[]): PhonePerfSlice | null {
  if (rows.length === 0) return null;
  const start = rows[0]!;
  const points: PhonePerfPoint[] = rows.map((row) => {
    const pct = finitePct(row.portfolio - start.portfolio) ?? 0;
    const spyPct =
      row.spy != null && start.spy != null && Number.isFinite(row.spy) && Number.isFinite(start.spy)
        ? finitePct(row.spy - start.spy)
        : null;
    return spyPct == null ? { t: pointTime(row), pct } : { t: pointTime(row), pct, spyPct };
  });
  const last = points[points.length - 1]!;
  return {
    returnPct: finitePct(last.pct),
    spyReturnPct: last.spyPct == null ? null : finitePct(last.spyPct),
    points: downsamplePerfPoints(points),
  };
}

function quoteChangePctPoints(quote: PhoneQuote | undefined): number | null {
  if (!quote) return null;
  if (quote.changePercent != null && Number.isFinite(quote.changePercent)) return quote.changePercent * 100;
  const mark = quote.mark ?? quote.last;
  if (mark != null && quote.close != null && quote.close !== 0 && Number.isFinite(mark) && Number.isFinite(quote.close)) {
    return ((mark / quote.close) - 1) * 100;
  }
  return null;
}

function spyDayFromCloses(closes: Array<{ date: string; close: number }>): number | null {
  if (closes.length < 2) return null;
  const last = closes[closes.length - 1]!;
  const prev = closes[closes.length - 2]!;
  if (!(prev.close > 0) || !Number.isFinite(last.close)) return null;
  return ((last.close / prev.close) - 1) * 100;
}

/** Live 1D slice from signed exposure and quote day-change. Dollars stay on the Mac. */
export function daySliceFromQuotes(input: {
  asOf: string;
  exposure: ReadonlyArray<{ symbol: string; marketValue: number }>;
  quotes: Record<string, PhoneQuote>;
  spyQuotes?: PhoneQuote | null;
  spyCloses?: Array<{ date: string; close: number }>;
}): PhonePerfSlice | null {
  const rows = input.exposure
    .map((row) => {
      const symbol = phoneSymbol(row.symbol);
      if (!symbol || !Number.isFinite(row.marketValue) || row.marketValue === 0) return null;
      return { marketValue: row.marketValue, changePctPoints: quoteChangePctPoints(input.quotes[symbol]) };
    })
    .filter((row): row is { marketValue: number; changePctPoints: number | null } => row != null);
  const returnPct = finitePct(portfolioPctFromMarkedValues(rows));
  const spyFromQuote = finitePct(quoteChangePctPoints(input.spyQuotes ?? undefined));
  const spyReturnPct = spyFromQuote ?? finitePct(spyDayFromCloses(input.spyCloses ?? []));
  if (returnPct == null && spyReturnPct == null) return null;
  const start = `${input.asOf.slice(0, 10)}T14:30:00.000Z`;
  const points: PhonePerfPoint[] = [
    spyReturnPct == null ? { t: start, pct: 0 } : { t: start, pct: 0, spyPct: 0 },
    spyReturnPct == null
      ? { t: input.asOf, pct: returnPct ?? 0 }
      : { t: input.asOf, pct: returnPct ?? 0, spyPct: spyReturnPct },
  ];
  return { returnPct, spyReturnPct, points };
}

function historySeries(
  db: Database.Database,
  flavor: FlavorId,
  nowMs: number,
): {
  series: ReturnType<typeof collapseToTradingDays>;
  spy: Array<{ date: string; close: number }>;
  qqq: Array<{ date: string; close: number }>;
} {
  const denseAll = mergeMissingSnapshotDays(
    getGlanceAlignedPortfolioValueSeriesByBucket("combined", db, flavor),
    mainBookSnapshotRows(
      flavor,
      db
        .prepare(`SELECT snapshot_date, total_value FROM portfolio_snapshots WHERE bucket = ? ORDER BY snapshot_date ASC`)
        .all("combined") as Array<{ snapshot_date: string; total_value: number }>,
    ),
  );
  const tradingDaySeriesAll = collapseToTradingDays(denseAll);
  const { baselineYmd } = resolvePerformanceTrackingBaselineYmd(tradingDaySeriesAll, new Date(nowMs));
  return {
    series: filterSeriesFromBaseline(tradingDaySeriesAll, baselineYmd),
    spy: getCachedBenchmarkSeriesLocal(db, "SPY"),
    qqq: getCachedBenchmarkSeriesLocal(db, "QQQ"),
  };
}

function chartRowsForWindow(
  series: ReturnType<typeof collapseToTradingDays>,
  spy: Array<{ date: string; close: number }>,
  qqq: Array<{ date: string; close: number }>,
  period: Exclude<PhonePerfPeriod, "1D">,
  nowMs: number,
): PerformanceHistoryChartRow[] {
  const cutoff = timeframeToCutoffIso(period, nowMs);
  const inWindow = cutoff ? series.filter((point) => portfolioAsOfIsoDate(point.asOf) >= cutoff) : series;
  const used = inWindow.length >= 2 ? inWindow : series;
  if (used.length === 0) return [];
  return extendChartDataThroughNow(chartDataFromDenseSeries(used, spy, qqq), spy, qqq, nowMs);
}

/**
 * Build the phone performance block from the same history and today math as the desktop.
 * The returned object is percentages and indexed points only.
 */
export function loadPhonePerformance(
  db: Database.Database,
  opts: {
    flavor: FlavorId;
    dataMode: DataMode;
    asOf: string;
    snapshot: PhoneSnapshot;
    quotes: Record<string, PhoneQuote>;
  },
): PhonePerformance | undefined {
  try {
    const nowMs = Number.isFinite(Date.parse(opts.asOf)) ? Date.parse(opts.asOf) : Date.now();
    const periods: PhonePerformance["periods"] = {};
    let spyCloses: Array<{ date: string; close: number }> = [];
    try {
      const history = historySeries(db, opts.flavor, nowMs);
      spyCloses = history.spy;
      for (const period of PHONE_PERF_PERIODS) {
        if (period === "1D") continue;
        const slice = sliceFromChartRows(chartRowsForWindow(history.series, history.spy, history.qqq, period, nowMs));
        if (slice) periods[period] = slice;
      }
    } catch {
      spyCloses = [];
    }

    try {
      const exposure = rollupExposureBuckets(getUnderlyingExposureByBucket(opts.dataMode, undefined, opts.flavor, db)).map(
        (row) => ({
          symbol: row.underlyingSymbol,
          marketValue: row.spotMarketValue + row.syntheticMarketValue,
        }),
      );
      const day = daySliceFromQuotes({
        asOf: opts.asOf,
        exposure,
        quotes: opts.quotes,
        spyQuotes: opts.quotes.SPY ?? null,
        spyCloses,
      });
      if (day) periods["1D"] = day;
    } catch {
      const fallback = sliceFromChartRows(
        (() => {
          try {
            const history = historySeries(db, opts.flavor, nowMs);
            if (history.series.length === 0) return [];
            return extendChartDataThroughNow(
              chartDataFromDenseSeries(history.series, history.spy, history.qqq),
              history.spy,
              history.qqq,
              nowMs,
            ).slice(-2);
          } catch {
            return [];
          }
        })(),
      );
      if (fallback) periods["1D"] = fallback;
    }

    if (Object.keys(periods).length === 0) return undefined;
    return { asOf: opts.asOf, periods };
  } catch {
    return undefined;
  }
}
