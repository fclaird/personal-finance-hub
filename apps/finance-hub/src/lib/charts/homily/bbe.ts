import { hhv, linregForecast, llv, tdxEma, tdxSma, type HomilyBar, type Num } from "@/lib/charts/homily/math";

export type BbeRibbonPoint = {
  fast: Num;
  mid1: Num;
  mid2: Num;
  slow: Num;
  bull: boolean | null;
};

export type GcandColor = "turnUp" | "turnDown" | "bull" | "bear";

export type KdjPoint = {
  rsv: Num;
  k: Num;
  d: Num;
  j: Num;
};

/** BBE ribbon: FORCAST(EMA(A1, 8/11/14/17), 6). Fast >= slow paints red, otherwise blue. */
export function bbeRibbon(bars: readonly HomilyBar[]): BbeRibbonPoint[] {
  const a1 = bars.map((bar) => (3 * bar.close + bar.open + bar.high + bar.low) / 6);
  const fast = linregForecast(tdxEma(a1, 8), 6);
  const mid1 = linregForecast(tdxEma(a1, 11), 6);
  const mid2 = linregForecast(tdxEma(a1, 14), 6);
  const slow = linregForecast(tdxEma(a1, 17), 6);
  return bars.map((_, i) => {
    const f = fast[i] ?? null;
    const s = slow[i] ?? null;
    return {
      fast: f,
      mid1: mid1[i] ?? null,
      mid2: mid2[i] ?? null,
      slow: s,
      bull: f == null || s == null ? null : f >= s,
    };
  });
}

/** KDJ(9, 3, 3) with Tongdaxin SMA smoothing. */
export function kdj(bars: readonly HomilyBar[], period = 9, kPeriod = 3, dPeriod = 3): KdjPoint[] {
  const highs = bars.map((bar) => bar.high);
  const lows = bars.map((bar) => bar.low);
  const highN = hhv(highs, period);
  const lowN = llv(lows, period);
  const rsv: Num[] = bars.map((bar, i) => {
    const hi = highN[i];
    const lo = lowN[i];
    if (hi == null || lo == null) return null;
    const span = hi - lo;
    return span === 0 ? 50 : ((bar.close - lo) / span) * 100;
  });
  const k = tdxSma(rsv, kPeriod, 1);
  const d = tdxSma(k, dPeriod, 1);
  return bars.map((_, i) => {
    const kk = k[i] ?? null;
    const dd = d[i] ?? null;
    return {
      rsv: rsv[i] ?? null,
      k: kk,
      d: dd,
      j: kk == null || dd == null ? null : 3 * kk - 2 * dd,
    };
  });
}

/** GCAND 4-color candles from J crossing 50. */
export function gcandColors(bars: readonly HomilyBar[]): Array<GcandColor | null> {
  const series = kdj(bars);
  return series.map((point, i) => {
    if (point.j == null) return null;
    const prev = i > 0 ? series[i - 1]!.j : null;
    if (prev != null && prev < 50 && point.j >= 50) return "turnUp";
    if (prev != null && prev > 50 && point.j <= 50) return "turnDown";
    return point.j >= 50 ? "bull" : "bear";
  });
}
