import type { Num } from "@/lib/charts/homily/math";

/** Homily / Asian 3-set RSI periods. */
export const TRIPLE_RSI_PERIODS = [6, 12, 24] as const;

export const RSI_OVERSOLD_LOW = 20;
export const RSI_OVERSOLD_HIGH = 30;
export const RSI_OVERBOUGHT_LOW = 80;
export const RSI_OVERBOUGHT_HIGH = 95;

/** Wilder RSI. First average is the SMA of the first `period` changes. */
export function wilderRsi(closes: readonly number[], period: number): Num[] {
  const out: Num[] = closes.map(() => null);
  if (period < 1 || closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const delta = closes[i]! - closes[i - 1]!;
    if (delta >= 0) gain += delta;
    else loss -= delta;
  }
  gain /= period;
  loss /= period;
  out[period] = rsiFrom(gain, loss);
  for (let i = period + 1; i < closes.length; i++) {
    const delta = closes[i]! - closes[i - 1]!;
    const up = delta > 0 ? delta : 0;
    const down = delta < 0 ? -delta : 0;
    gain = (gain * (period - 1) + up) / period;
    loss = (loss * (period - 1) + down) / period;
    out[i] = rsiFrom(gain, loss);
  }
  return out;
}

function rsiFrom(gain: number, loss: number): number {
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

export type TripleRsi = {
  rsi6: Num[];
  rsi12: Num[];
  rsi24: Num[];
};

export function tripleRsi(closes: readonly number[]): TripleRsi {
  return {
    rsi6: wilderRsi(closes, TRIPLE_RSI_PERIODS[0]),
    rsi12: wilderRsi(closes, TRIPLE_RSI_PERIODS[1]),
    rsi24: wilderRsi(closes, TRIPLE_RSI_PERIODS[2]),
  };
}
