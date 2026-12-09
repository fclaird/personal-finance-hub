export const CHANGE_MODE_STORAGE_KEY = "fh.chart.changeMode.v1";

export type ChangeMode = "percent" | "dollars";

export type DayChange = {
  dollars: number | null;
  percent: number | null;
};

export type ChangeTone = "up" | "down" | "flat";

/** Candle green and red, with a light neutral for zero or a missing print. */
export const CHANGE_TONE_COLOR: Record<ChangeTone, string> = {
  up: "#089981",
  down: "#F23645",
  flat: "#d4d4d8",
};

/**
 * Today's move from the last price and the previous close.
 * Percent is in points (1.18 means +1.18%). Missing prices stay null.
 */
export function dayChange(last: number | null, previousClose: number | null): DayChange {
  if (last == null || previousClose == null) return { dollars: null, percent: null };
  if (!Number.isFinite(last) || !Number.isFinite(previousClose) || previousClose === 0) {
    return { dollars: null, percent: null };
  }
  const dollars = last - previousClose;
  return { dollars, percent: (dollars / previousClose) * 100 };
}

export function changeTone(value: number | null): ChangeTone {
  if (value == null || !Number.isFinite(value) || value === 0) return "flat";
  return value > 0 ? "up" : "down";
}

export function formatListChange(change: DayChange, mode: ChangeMode): string {
  const value = mode === "percent" ? change.percent : change.dollars;
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return mode === "percent" ? `${sign}${value.toFixed(2)}%` : `${sign}${value.toFixed(2)}`;
}

export function readChangeMode(storage: { getItem(key: string): string | null }): ChangeMode {
  return storage.getItem(CHANGE_MODE_STORAGE_KEY) === "dollars" ? "dollars" : "percent";
}

export function writeChangeMode(storage: { setItem(key: string, value: string): void }, mode: ChangeMode): void {
  storage.setItem(CHANGE_MODE_STORAGE_KEY, mode);
}

/**
 * Book order uses the exposure rollup's signed size, largest absolute value first.
 * Size is spot market value plus delta-adjusted synthetic market value.
 */
export function sortByExposure(symbols: readonly string[], sizeBySymbol: ReadonlyMap<string, number>): string[] {
  return [...symbols].sort((a, b) => {
    const av = Math.abs(sizeBySymbol.get(a) ?? 0);
    const bv = Math.abs(sizeBySymbol.get(b) ?? 0);
    if (bv !== av) return bv - av;
    return a.localeCompare(b);
  });
}

export function exposureSize(row: { spotMarketValue: number; syntheticMarketValue: number }): number {
  return row.spotMarketValue + row.syntheticMarketValue;
}

/** Share of total absolute exposure, biggest bucket first. Labels match the phone book. */
export const SIZE_BUCKETS = [">15%", "5-15%", "2-5%", "<2%"] as const;
export type SizeBucket = (typeof SIZE_BUCKETS)[number];

const SIZE_BUCKET_RANK: Record<SizeBucket, number> = {
  ">15%": 0,
  "5-15%": 1,
  "2-5%": 2,
  "<2%": 3,
};

/**
 * Biggest size bucket first. Rows that share a bucket keep the order they arrived in,
 * so a caller can pass largest-exposure-first and not attach the dollar size.
 */
export function sortBySizeBucket<T extends { bucket: SizeBucket }>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => SIZE_BUCKET_RANK[a.row.bucket] - SIZE_BUCKET_RANK[b.row.bucket] || a.index - b.index)
    .map((item) => item.row);
}
