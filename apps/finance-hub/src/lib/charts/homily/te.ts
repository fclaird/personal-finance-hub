import { linregForecast, tdxEma, typical4, type HomilyBar, type Num } from "@/lib/charts/homily/math";

export const TE_PERIODS: ReadonlyArray<readonly [number, number, number]> = [
  [3, 6, 9],
  [5, 10, 20],
  [7, 14, 28],
  [9, 18, 36],
  [11, 22, 44],
  [13, 26, 52],
  [21, 34, 68],
];

export type TeLine = {
  values: Num[];
  rising: Array<boolean | null>;
};

export type TrendExpert = {
  lines: TeLine[];
  tower: Num[];
  towerRising: Array<boolean | null>;
};

function tripleEma(source: readonly number[], periods: readonly [number, number, number]): number[] {
  const a = tdxEma(source, periods[0]);
  const b = tdxEma(source, periods[1]);
  const c = tdxEma(source, periods[2]);
  return source.map((_, i) => ((a[i] ?? 0) + (b[i] ?? 0) + (c[i] ?? 0)) / 3);
}

function slopeFlags(values: readonly Num[]): Array<boolean | null> {
  return values.map((value, i) => {
    const prev = i > 0 ? values[i - 1] : null;
    if (value == null || prev == null) return null;
    return value > prev;
  });
}

/** Trend Expert: 7 FORCAST(6) triple-EMA lines plus TOWERC tower values. */
export function trendExpert(bars: readonly HomilyBar[]): TrendExpert {
  const price = bars.map((bar) => typical4(bar));
  const lines = TE_PERIODS.map((periods) => {
    const values = linregForecast(tripleEma(price, periods), 6);
    return { values, rising: slopeFlags(values) };
  });
  const towerSrc = bars.map((bar) => (3 * bar.close + 2 * bar.open + bar.high + bar.low) / 7);
  const tower = linregForecast(tdxEma(towerSrc, 3), 6);
  return { lines, tower, towerRising: slopeFlags(tower) };
}
