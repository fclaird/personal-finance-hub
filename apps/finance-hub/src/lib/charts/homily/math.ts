/** Shared Homily / TDX math. Null means the window is not ready yet. */

export type Num = number | null;

export type HomilyBar = {
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function typical4(bar: HomilyBar): number {
  return (bar.open + bar.high + bar.low + bar.close) / 4;
}

/**
 * TDX EMA: seed with the first value, then Y = (2X + (N-1)Y') / (N+1).
 * Homily TE and BBE ports are Tongdaxin formulas, so they use this seed.
 */
export function tdxEma(values: readonly number[], period: number): Num[] {
  const out: Num[] = values.map(() => null);
  if (period < 1 || values.length === 0) return out;
  let prev = values[0]!;
  out[0] = prev;
  for (let i = 1; i < values.length; i++) {
    prev = (2 * values[i]! + (period - 1) * prev) / (period + 1);
    out[i] = prev;
  }
  return out;
}

/**
 * TDX SMA(X, N, M): Y = (M*X + (N-M)*Y') / N. The first value seeds Y.
 * KDJ uses SMA(RSV, 3, 1) and SMA(K, 3, 1).
 */
export function tdxSma(values: readonly Num[], period: number, weight: number): Num[] {
  const out: Num[] = values.map(() => null);
  if (period < 1) return out;
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    const x = values[i];
    if (x == null || !Number.isFinite(x)) {
      prev = null;
      continue;
    }
    prev = prev == null ? x : (weight * x + (period - weight) * prev) / period;
    out[i] = prev;
  }
  return out;
}

/** Linear-regression forecast at the current bar (TDX FORCAST). */
export function linregForecast(values: readonly Num[], period: number): Num[] {
  const out: Num[] = values.map(() => null);
  if (period < 2) return out;
  for (let i = period - 1; i < values.length; i++) {
    let sumX = 0;
    let sumY = 0;
    let sumXY = 0;
    let sumXX = 0;
    let ok = true;
    for (let k = 0; k < period; k++) {
      const y = values[i - period + 1 + k];
      if (y == null || !Number.isFinite(y)) {
        ok = false;
        break;
      }
      sumX += k;
      sumY += y;
      sumXY += k * y;
      sumXX += k * k;
    }
    if (!ok) continue;
    const denom = period * sumXX - sumX * sumX;
    if (denom === 0) {
      out[i] = sumY / period;
      continue;
    }
    const slope = (period * sumXY - sumX * sumY) / denom;
    const intercept = (sumY - slope * sumX) / period;
    out[i] = intercept + slope * (period - 1);
  }
  return out;
}

export function hhv(values: readonly number[], period: number): Num[] {
  const out: Num[] = values.map(() => null);
  if (period < 1) return out;
  for (let i = period - 1; i < values.length; i++) {
    let high = -Infinity;
    for (let j = i - period + 1; j <= i; j++) high = Math.max(high, values[j]!);
    out[i] = high;
  }
  return out;
}

export function llv(values: readonly number[], period: number): Num[] {
  const out: Num[] = values.map(() => null);
  if (period < 1) return out;
  for (let i = period - 1; i < values.length; i++) {
    let low = Infinity;
    for (let j = i - period + 1; j <= i; j++) low = Math.min(low, values[j]!);
    out[i] = low;
  }
  return out;
}

/** SMA that stays null until `period` finite values are available. */
export function smaFinite(values: readonly Num[], period: number): Num[] {
  const out: Num[] = values.map(() => null);
  if (period < 1) return out;
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    let ok = true;
    for (let j = i - period + 1; j <= i; j++) {
      const value = values[j];
      if (value == null || !Number.isFinite(value)) {
        ok = false;
        break;
      }
      sum += value;
    }
    if (ok) out[i] = sum / period;
  }
  return out;
}

export function lastFinite(values: readonly Num[]): number | null {
  for (let i = values.length - 1; i >= 0; i--) {
    const value = values[i];
    if (value != null && Number.isFinite(value)) return value;
  }
  return null;
}
