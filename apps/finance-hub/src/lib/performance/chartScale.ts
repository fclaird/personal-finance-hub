/** Client-safe transforms for the Performance chart scale toolbar. */

export type YScaleMode = "linear" | "log";
export type DisplayMode = "pct" | "indexed" | "value";
export type YFitMode = "auto" | "zero";

export const INDEXED_BASE = 10_000;
export const PCT_GROWTH_BASE = 100;

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Growth of $10,000 from a window return in percent points. */
export function pctToIndexedUsd(pct: number, base = INDEXED_BASE): number | null {
  if (!isFiniteNumber(pct) || !isFiniteNumber(base) || !(base > 0)) return null;
  const indexed = base * (1 + pct / 100);
  return Number.isFinite(indexed) ? indexed : null;
}

/** Convert a window return in percent points into a 100-based growth index. */
export function pctToGrowthIndex(pct: number): number | null {
  if (!isFiniteNumber(pct)) return null;
  const index = PCT_GROWTH_BASE + pct;
  return Number.isFinite(index) ? index : null;
}

/**
 * Plot value for the selected display mode.
 * `% Return` stays in percent points. Indexed uses $10,000. `$ Value` uses the
 * raw portfolio print and ignores benchmark percent series.
 */
export function transformDisplayValue(
  pct: number | null | undefined,
  rawValue: number | null | undefined,
  mode: DisplayMode,
): number | null {
  if (mode === "value") {
    return isFiniteNumber(rawValue) ? rawValue : null;
  }
  if (!isFiniteNumber(pct)) return null;
  if (mode === "indexed") return pctToIndexedUsd(pct);
  return pct;
}

/** Logarithmic axes cannot plot zero or negative values. */
export function logSafeValue(value: number | null | undefined): number | null {
  if (!isFiniteNumber(value) || !(value > 0)) return null;
  return value;
}

/**
 * When `% Return` is on a log axis, plot the 100-based growth index so a
 * negative window return can still sit above zero.
 */
export function plotValueForScale(
  displayValue: number | null | undefined,
  mode: DisplayMode,
  scale: YScaleMode,
): number | null {
  if (!isFiniteNumber(displayValue)) return null;
  if (scale !== "log") return displayValue;
  if (mode === "pct") return logSafeValue(pctToGrowthIndex(displayValue));
  return logSafeValue(displayValue);
}

export function axisTickFromPlotValue(
  plotValue: number,
  mode: DisplayMode,
  scale: YScaleMode,
): number {
  if (scale === "log" && mode === "pct") return plotValue - PCT_GROWTH_BASE;
  return plotValue;
}

export function baselineForDisplay(mode: DisplayMode, windowStartValue: number | null): number {
  if (mode === "indexed") return INDEXED_BASE;
  if (mode === "value") return isFiniteNumber(windowStartValue) ? windowStartValue : 0;
  return 0;
}

function finiteValues(values: readonly (number | null | undefined)[]): number[] {
  return values.filter(isFiniteNumber);
}

/**
 * Y domain for the visible series.
 * Auto-fit hugs the data. Zero-based includes the display baseline (0%, $10k, or window start).
 */
export function yAxisDomain(
  values: readonly (number | null | undefined)[],
  fit: YFitMode,
  mode: DisplayMode,
  scale: YScaleMode,
  windowStartValue: number | null,
): [number, number] | ["auto", "auto"] {
  const plotted = finiteValues(values)
    .map((value) => plotValueForScale(value, mode, scale))
    .filter(isFiniteNumber);
  if (plotted.length === 0) return ["auto", "auto"];

  let min = Math.min(...plotted);
  let max = Math.max(...plotted);
  if (fit === "zero") {
    const baselineDisplay = baselineForDisplay(mode, windowStartValue);
    const baselinePlot = plotValueForScale(baselineDisplay, mode, scale);
    if (isFiniteNumber(baselinePlot)) {
      min = Math.min(min, baselinePlot);
      max = Math.max(max, baselinePlot);
    }
  }

  if (min === max) {
    const pad = Math.abs(min) * 0.02 || 1;
    min -= pad;
    max += pad;
  } else {
    const pad = (max - min) * 0.06;
    min -= pad;
    max += pad;
  }

  if (scale === "log") {
    min = Math.max(min, 1e-6);
    if (!(max > min)) max = min * 1.02;
  }

  return [min, max];
}

export function seriesHasNonPositive(
  values: readonly (number | null | undefined)[],
  mode: DisplayMode,
  scale: YScaleMode,
): boolean {
  if (scale !== "log") return false;
  return finiteValues(values).some((value) => plotValueForScale(value, mode, scale) == null);
}
