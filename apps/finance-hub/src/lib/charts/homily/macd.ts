import { ema } from "@/lib/charts/indicators";

import type { Num } from "@/lib/charts/homily/math";

export type MacdPoint = {
  dif: Num;
  dea: Num;
  hist: Num;
};

/**
 * Appel MACD(12, 26, 9).
 * DIF = EMA(close, 12) - EMA(close, 26)
 * DEA = EMA(DIF, 9)
 * Histogram uses the Chinese 2× convention: 2 * (DIF - DEA)
 */
export function macd(closes: readonly number[], fast = 12, slow = 26, signal = 9): MacdPoint[] {
  const emaFast = ema(closes, fast);
  const emaSlow = ema(closes, slow);
  const dif: Num[] = closes.map((_, i) => {
    const a = emaFast[i];
    const b = emaSlow[i];
    return a == null || b == null ? null : a - b;
  });
  const firstDif = dif.findIndex((value) => value != null);
  const dea: Num[] = closes.map(() => null);
  if (firstDif >= 0) {
    const slice = dif.slice(firstDif).map((value) => value ?? 0);
    const deaSlice = ema(slice, signal);
    for (let i = 0; i < deaSlice.length; i++) dea[firstDif + i] = deaSlice[i] ?? null;
  }
  return closes.map((_, i) => {
    const d = dif[i] ?? null;
    const e = dea[i] ?? null;
    return {
      dif: d,
      dea: e,
      hist: d == null || e == null ? null : 2 * (d - e),
    };
  });
}
