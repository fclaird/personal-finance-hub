export type CandlePriceRange = { min: number; max: number };

/**
 * Autoscale stays on the candle high and low.
 * Reference prices (cost basis, extended print) are ignored on purpose:
 * a basis far from the bars must not widen the scale, and the chart omits
 * the price line entirely when that price is outside this range so the
 * axis does not pin a clamped label.
 */
export function candlePriceRange(
  bars: readonly { high: number; low: number }[],
  _referencePrices: readonly number[] = [],
): CandlePriceRange | null {
  let min = Infinity;
  let max = -Infinity;
  for (const bar of bars) {
    if (Number.isFinite(bar.low)) min = Math.min(min, bar.low);
    if (Number.isFinite(bar.high)) max = Math.max(max, bar.high);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min, max };
}

/** True when the reference price lies on the candle scale and can take a price line. */
export function referencePriceOnScale(price: number, range: CandlePriceRange | null): boolean {
  if (!range || !Number.isFinite(price)) return false;
  return price >= range.min && price <= range.max;
}
