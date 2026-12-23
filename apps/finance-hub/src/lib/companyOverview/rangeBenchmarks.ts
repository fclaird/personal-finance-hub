/** Align company and benchmark closes, rebase to % return, and score alpha spread. */

import {
  RANGE_KEYS,
  barOnOrBefore,
  normalizePriceBars,
  sliceBarsForRange,
  type PriceBar,
  type RangeKey,
} from "@/lib/companyOverview/rangeReturns";
import {
  CUSTOM_BENCHMARK_COLORS,
  MAX_CUSTOM_BENCHMARKS,
  PERFORMANCE_BENCHMARKS,
  SYNTHETIC_BENCHMARKS,
  customBenchmarkId,
  parseCustomBenchmarkSymbol,
  type OverlayBenchmarkId,
} from "@/lib/market/performanceBenchmarks";
import { alphaSpreadPct, blend6040Pct } from "@/lib/performance/benchmarkSpread";

export const COMPANY_PRESET_BENCHMARK_IDS = ["spy", "qqq", "iwm", "dia", "vt", "agg", "bal6040"] as const;
export type CompanyPresetBenchmarkId = (typeof COMPANY_PRESET_BENCHMARK_IDS)[number];

export const COMPARE_LINE_COLORS = ["#3fe6d9", "#60a5fa", "#c084fc", "#fbbf24"] as const;

export type OverlayCatalogItem = {
  id: OverlayBenchmarkId;
  label: string;
  color: string;
  dash: string;
  symbols: string[];
};

export type ComparisonPoint = {
  date: string;
  close: number;
  securityPct: number;
  overlays: Record<string, number | null>;
};

export type ComparisonSeries = {
  alignedStart: string | null;
  points: ComparisonPoint[];
  securityReturnPct: number | null;
  overlayReturns: Record<string, number | null>;
};

const PRESET_BY_ID = new Map<string, OverlayCatalogItem>();
for (const item of PERFORMANCE_BENCHMARKS) {
  if (!(COMPANY_PRESET_BENCHMARK_IDS as readonly string[]).includes(item.id)) continue;
  PRESET_BY_ID.set(item.id, {
    id: item.id,
    label: item.label,
    color: item.color,
    dash: item.dash,
    symbols: [item.symbol],
  });
}
for (const item of SYNTHETIC_BENCHMARKS) {
  PRESET_BY_ID.set(item.id, {
    id: item.id,
    label: item.label,
    color: item.color,
    dash: item.dash,
    symbols: ["SPY", "AGG"],
  });
}

export function companyPresetCatalog(): OverlayCatalogItem[] {
  return COMPANY_PRESET_BENCHMARK_IDS.map((id) => PRESET_BY_ID.get(id)!).filter(Boolean);
}

export function customOverlayItem(symbol: string, index: number): OverlayCatalogItem | null {
  const parsed = parseCustomBenchmarkSymbol(symbol);
  if (!parsed) return null;
  return {
    id: customBenchmarkId(parsed),
    label: parsed,
    color: CUSTOM_BENCHMARK_COLORS[index % CUSTOM_BENCHMARK_COLORS.length]!,
    dash: "4 2",
    symbols: [parsed],
  };
}

export function overlayCatalog(customSymbols: readonly string[]): OverlayCatalogItem[] {
  const custom = customSymbols
    .slice(0, MAX_CUSTOM_BENCHMARKS)
    .map((symbol, index) => customOverlayItem(symbol, index))
    .filter((item): item is OverlayCatalogItem => item != null);
  return [...companyPresetCatalog(), ...custom];
}

/** Symbols that must be fetched for the enabled overlay ids. 60/40 needs SPY and AGG. */
export function symbolsForOverlays(ids: readonly string[], catalog: readonly OverlayCatalogItem[]): string[] {
  const enabled = new Set(ids);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of catalog) {
    if (!enabled.has(item.id)) continue;
    for (const symbol of item.symbols) {
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      out.push(symbol);
    }
  }
  return out;
}

export function closeOnOrBefore(bars: readonly PriceBar[], ymd: string): number | null {
  const bar = barOnOrBefore(normalizePriceBars(bars), ymd);
  return bar?.close ?? null;
}

/**
 * First security date in the window where every required series has a close on or before that date.
 * Missing history is skipped; prices are never invented.
 */
export function firstAlignedDate(
  securitySlice: readonly PriceBar[],
  seriesBySymbol: Record<string, readonly PriceBar[]>,
  requiredSymbols: readonly string[],
): string | null {
  if (securitySlice.length === 0) return null;
  for (const bar of securitySlice) {
    const ready = requiredSymbols.every((symbol) => closeOnOrBefore(seriesBySymbol[symbol] ?? [], bar.date) != null);
    if (ready) return bar.date;
  }
  return null;
}

export function pctFromBaseline(close: number | null | undefined, baseline: number | null | undefined): number | null {
  if (typeof close !== "number" || !Number.isFinite(close) || !(close > 0)) return null;
  if (typeof baseline !== "number" || !Number.isFinite(baseline) || !(baseline > 0)) return null;
  return ((close / baseline) - 1) * 100;
}

function overlayPctAt(
  id: string,
  date: string,
  seriesBySymbol: Record<string, readonly PriceBar[]>,
  baselines: Record<string, number | null>,
): number | null {
  if (id === "bal6040") {
    const spy = pctFromBaseline(closeOnOrBefore(seriesBySymbol.SPY ?? [], date), baselines.SPY);
    const agg = pctFromBaseline(closeOnOrBefore(seriesBySymbol.AGG ?? [], date), baselines.AGG);
    return blend6040Pct(spy, agg);
  }
  const item = PRESET_BY_ID.get(id);
  const symbol = item?.symbols[0] ?? (id.startsWith("custom:") ? id.slice("custom:".length) : null);
  if (!symbol) return null;
  return pctFromBaseline(closeOnOrBefore(seriesBySymbol[symbol] ?? [], date), baselines[symbol]);
}

/**
 * Rebase the security and every overlay to 0% at the first aligned timestamp of the selected range.
 * Dates before that overlap are dropped. Later missing benchmark prints stay null.
 */
export function buildRangeComparison(opts: {
  securityBars: readonly PriceBar[];
  range: RangeKey;
  overlayIds: readonly string[];
  seriesBySymbol: Record<string, readonly PriceBar[]>;
  asOf?: string;
}): ComparisonSeries {
  const securitySlice = sliceBarsForRange(opts.securityBars, opts.range, opts.asOf);
  const catalog = overlayCatalog(
    opts.overlayIds.filter((id) => id.startsWith("custom:")).map((id) => id.slice("custom:".length)),
  );
  const required = symbolsForOverlays(opts.overlayIds, catalog);
  const alignedStart = firstAlignedDate(securitySlice, opts.seriesBySymbol, required);
  if (!alignedStart) {
    return { alignedStart: null, points: [], securityReturnPct: null, overlayReturns: {} };
  }

  const window = securitySlice.filter((bar) => bar.date >= alignedStart);
  const securityBase = closeOnOrBefore(window, alignedStart);
  const baselines: Record<string, number | null> = {};
  for (const symbol of required) {
    baselines[symbol] = closeOnOrBefore(opts.seriesBySymbol[symbol] ?? [], alignedStart);
  }

  const points: ComparisonPoint[] = [];
  for (const bar of window) {
    const securityPct = pctFromBaseline(bar.close, securityBase);
    if (securityPct == null) continue;
    const overlays: Record<string, number | null> = {};
    for (const id of opts.overlayIds) overlays[id] = overlayPctAt(id, bar.date, opts.seriesBySymbol, baselines);
    points.push({ date: bar.date, close: bar.close, securityPct, overlays });
  }

  const last = points.length > 0 ? points[points.length - 1]! : null;
  const overlayReturns: Record<string, number | null> = {};
  for (const id of opts.overlayIds) overlayReturns[id] = last?.overlays[id] ?? null;
  return {
    alignedStart,
    points,
    securityReturnPct: last?.securityPct ?? null,
    overlayReturns,
  };
}

export function overlayAlphaPct(
  securityReturnPct: number | null | undefined,
  overlayReturnPct: number | null | undefined,
): number | null {
  return alphaSpreadPct(securityReturnPct, overlayReturnPct);
}

export type CompareChartRow = {
  date: string;
  closes: Record<string, number | null>;
  returns: Record<string, number | null>;
};

/**
 * Align 2–4 underlyings on overlapping security dates and rebase each to 0% at the first shared print.
 */
export function buildMultiSecurityComparison(opts: {
  primary: string;
  seriesBySymbol: Record<string, readonly PriceBar[]>;
  symbols: readonly string[];
  range: RangeKey;
  asOf?: string;
}): { alignedStart: string | null; rows: CompareChartRow[]; returns: Record<string, number | null> } {
  const primarySlice = sliceBarsForRange(opts.seriesBySymbol[opts.primary] ?? [], opts.range, opts.asOf);
  const others = opts.symbols.filter((symbol) => symbol !== opts.primary);
  const alignedStart = firstAlignedDate(primarySlice, opts.seriesBySymbol, others);
  if (!alignedStart) return { alignedStart: null, rows: [], returns: {} };

  const window = primarySlice.filter((bar) => bar.date >= alignedStart);
  const baselines: Record<string, number | null> = {};
  for (const symbol of opts.symbols) {
    baselines[symbol] = closeOnOrBefore(opts.seriesBySymbol[symbol] ?? [], alignedStart);
  }

  const rows: CompareChartRow[] = window.map((bar) => {
    const closes: Record<string, number | null> = {};
    const returns: Record<string, number | null> = {};
    for (const symbol of opts.symbols) {
      const close =
        symbol === opts.primary ? bar.close : closeOnOrBefore(opts.seriesBySymbol[symbol] ?? [], bar.date);
      closes[symbol] = close;
      returns[symbol] = pctFromBaseline(close, baselines[symbol]);
    }
    return { date: bar.date, closes, returns };
  });

  const last = rows.length > 0 ? rows[rows.length - 1]! : null;
  const returns: Record<string, number | null> = {};
  for (const symbol of opts.symbols) returns[symbol] = last?.returns[symbol] ?? null;
  return { alignedStart, rows, returns };
}

export function comparisonRangeReturns(
  securityBars: readonly PriceBar[],
  range: RangeKey,
  overlayIds: readonly string[],
  seriesBySymbol: Record<string, readonly PriceBar[]>,
  asOf?: string,
): ComparisonSeries {
  return buildRangeComparison({ securityBars, range, overlayIds, seriesBySymbol, asOf });
}

export { RANGE_KEYS };
