import type { HomilyBar } from "@/lib/charts/homily/math";

export const CYQ_BINS = 150;
export const CYQ_WINDOW = 210;

export type CyqBin = {
  price: number;
  chips: number;
};

export type CyqSnapshot = {
  close: number;
  minPrice: number;
  maxPrice: number;
  bins: CyqBin[];
  profitPct: number;
  hungPct: number;
  usedFloat: boolean;
  winner: (price: number) => number;
};

export type CyqInputBar = HomilyBar & { volume: number };

function turnoverRate(
  bars: readonly CyqInputBar[],
  index: number,
  floatShares: number | null,
): { rate: number; usedFloat: boolean } {
  const volume = Math.max(0, bars[index]!.volume);
  if (floatShares != null && floatShares > 0) {
    return { rate: Math.min(1, volume / floatShares), usedFloat: true };
  }
  const period = Math.min(CYQ_WINDOW, index + 1);
  let sum = 0;
  for (let i = index - period + 1; i <= index; i++) sum += Math.max(0, bars[i]!.volume);
  const avg = period > 0 ? sum / period : 0;
  const rate = avg > 0 ? Math.min(1, (volume / avg) * 0.02) : 0.02;
  return { rate, usedFloat: false };
}

function distribute(
  chips: number[],
  minPrice: number,
  accuracy: number,
  bar: CyqInputBar,
  turnover: number,
) {
  const binsN = chips.length;
  const avg = (bar.open + bar.high + bar.low + bar.close) / 4;
  if (bar.high === bar.low) {
    const idx = Math.min(binsN - 1, Math.max(0, Math.round((avg - minPrice) / accuracy)));
    chips[idx] = (chips[idx] ?? 0) + turnover;
    return;
  }
  const highIdx = Math.min(binsN - 1, Math.max(0, Math.floor((bar.high - minPrice) / accuracy)));
  const lowIdx = Math.min(binsN - 1, Math.max(0, Math.floor((bar.low - minPrice) / accuracy + 0.99)));
  const peak = 2 / (bar.high - bar.low);
  for (let j = lowIdx; j <= highIdx; j++) {
    const price = minPrice + accuracy * j;
    let weight: number;
    if (price <= avg) {
      weight = Math.abs(avg - bar.low) < 1e-8 ? peak : ((price - bar.low) / (avg - bar.low)) * peak;
    } else {
      weight = Math.abs(bar.high - avg) < 1e-8 ? peak : ((bar.high - price) / (bar.high - avg)) * peak;
    }
    chips[j] = (chips[j] ?? 0) + Math.max(0, weight) * turnover;
  }
}

function winnerOf(chips: readonly number[], minPrice: number, accuracy: number, price: number): number {
  let total = 0;
  let below = 0;
  for (let i = 0; i < chips.length; i++) {
    const mass = chips[i] ?? 0;
    total += mass;
    if (price >= minPrice + i * accuracy) below += mass;
  }
  return total === 0 ? 0 : below / total;
}

/**
 * Triangular turnover-decay CYQ at `endIndex` (inclusive).
 * Uses the last 210 bars, 150 price bins, and float when it is available.
 */
export function cyqAt(
  bars: readonly CyqInputBar[],
  endIndex: number,
  floatShares: number | null = null,
): CyqSnapshot | null {
  if (endIndex < 0 || endIndex >= bars.length) return null;
  const start = Math.max(0, endIndex - CYQ_WINDOW + 1);
  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (let i = start; i <= endIndex; i++) {
    minPrice = Math.min(minPrice, bars[i]!.low);
    maxPrice = Math.max(maxPrice, bars[i]!.high);
  }
  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) return null;
  if (maxPrice === minPrice) maxPrice = minPrice + 1;
  const accuracy = Math.max(0.01, (maxPrice - minPrice) / (CYQ_BINS - 1));
  const chips = Array.from({ length: CYQ_BINS }, () => 0);
  let usedFloat = floatShares != null && floatShares > 0;
  for (let i = start; i <= endIndex; i++) {
    const turn = turnoverRate(bars, i, floatShares);
    usedFloat = turn.usedFloat;
    for (let n = 0; n < chips.length; n++) chips[n] = (chips[n] ?? 0) * (1 - turn.rate);
    distribute(chips, minPrice, accuracy, bars[i]!, turn.rate);
  }
  const close = bars[endIndex]!.close;
  const winner = (price: number) => winnerOf(chips, minPrice, accuracy, price);
  const profitPct = winner(close) * 100;
  return {
    close,
    minPrice,
    maxPrice,
    bins: chips.map((mass, i) => ({ price: minPrice + i * accuracy, chips: mass })),
    profitPct,
    hungPct: 100 - profitPct,
    usedFloat,
    winner,
  };
}

/** Snapshot after every bar. Early bars still compute on the history available so far. */
export function cyqSeries(bars: readonly CyqInputBar[], floatShares: number | null = null): Array<CyqSnapshot | null> {
  return bars.map((_, i) => cyqAt(bars, i, floatShares));
}
