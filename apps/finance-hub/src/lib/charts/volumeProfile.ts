export type ProfileBar = {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type ProfileBin = {
  low: number;
  high: number;
  up: number;
  down: number;
};

/**
 * Distribute each bar's volume uniformly across the price bins its range
 * overlaps. Up volume is a bar that closed at or above its open.
 */
export function volumeProfile(bars: readonly ProfileBar[], bins = 24): ProfileBin[] {
  const count = Math.max(1, Math.round(bins));
  if (bars.length === 0) return [];
  let min = Infinity;
  let max = -Infinity;
  for (const bar of bars) {
    if (bar.low < min) min = bar.low;
    if (bar.high > max) max = bar.high;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max === min) max = min + 1;
  const width = (max - min) / count;
  const out: ProfileBin[] = Array.from({ length: count }, (_, i) => ({
    low: min + i * width,
    high: min + (i + 1) * width,
    up: 0,
    down: 0,
  }));
  for (const bar of bars) {
    if (!(bar.volume > 0)) continue;
    const up = bar.close >= bar.open;
    const span = bar.high - bar.low;
    if (span <= 0) {
      const idx = Math.min(count - 1, Math.max(0, Math.floor((bar.close - min) / width)));
      if (up) out[idx]!.up += bar.volume;
      else out[idx]!.down += bar.volume;
      continue;
    }
    for (const bin of out) {
      const overlap = Math.min(bar.high, bin.high) - Math.max(bar.low, bin.low);
      if (overlap <= 0) continue;
      const share = bar.volume * (overlap / span);
      if (up) bin.up += share;
      else bin.down += share;
    }
  }
  return out;
}

/** Bars whose indexes fall inside a lightweight-charts logical range. */
export function visibleCandleSlice<T>(candles: readonly T[], from: number, to: number): T[] {
  if (candles.length === 0 || !Number.isFinite(from) || !Number.isFinite(to)) return [];
  const start = Math.max(0, Math.min(candles.length - 1, Math.floor(Math.min(from, to))));
  const end = Math.max(start, Math.min(candles.length - 1, Math.ceil(Math.max(from, to))));
  return candles.slice(start, end + 1);
}

/**
 * One bin per about four vertical pixels, capped so a tall chart stays near 160 bins
 * and a short one does not drop back to a coarse fixed grid.
 */
export function visibleProfileBinCount(heightPx: number): number {
  const raw = Math.round(Math.max(0, heightPx) / 4);
  return Math.max(48, Math.min(160, raw || 48));
}

/**
 * Histogram width. The previous overlay used 16% of chart width with a 40px floor;
 * both values are halved so the bars stay in proportion and take half the room.
 */
export const PROFILE_MAX_WIDTH_FRACTION = 0.08;
export const PROFILE_MIN_WIDTH_PX = 20;
/** Overlay inset from the host's right edge, leaving the price axis clear. */
export const PROFILE_AXIS_GUTTER_PX = 72;
/** Space between the last candle and the left edge of the longest profile bar. */
export const PROFILE_CANDLE_GAP_PX = 10;
export const PROFILE_DEFAULT_BAR_SPACING = 6;

export function profileHistogramRoomPx(chartWidth: number): number {
  return Math.max(PROFILE_MIN_WIDTH_PX, Math.max(0, chartWidth) * PROFILE_MAX_WIDTH_FRACTION);
}

export function profileRightEdgePx(chartWidth: number): number {
  return Math.max(0, chartWidth - PROFILE_AXIS_GUTTER_PX);
}

export function profileLeftEdgePx(chartWidth: number): number {
  return profileRightEdgePx(chartWidth) - profileHistogramRoomPx(chartWidth);
}

/**
 * Plot whitespace, in pixels, that keeps the latest candles left of the histogram.
 * `plotWidth` is the time-scale width. When it is missing, assume the axis gutter.
 */
export function profilePlotPaddingPx(chartWidth: number, plotWidth: number): number {
  const width = Math.max(0, chartWidth);
  const plot = plotWidth > 0 ? plotWidth : Math.max(0, width - PROFILE_AXIS_GUTTER_PX);
  return Math.max(0, Math.ceil(plot - profileLeftEdgePx(width) + PROFILE_CANDLE_GAP_PX));
}

export function profileRightOffsetBars(input: {
  profileVisible: boolean;
  chartWidth: number;
  plotWidth: number;
  barSpacing: number;
  compactBars: number;
}): number {
  const compact = Math.max(0, input.compactBars);
  if (!input.profileVisible) return compact;
  const spacing = input.barSpacing > 0 ? input.barSpacing : PROFILE_DEFAULT_BAR_SPACING;
  const bars = Math.ceil(profilePlotPaddingPx(input.chartWidth, input.plotWidth) / spacing);
  return Math.max(compact, bars);
}

/** Opening window. Compact `to` stays `barCount + compactExtra` when the profile is off. */
export function initialChartVisibleRange(input: {
  barCount: number;
  lookback: number;
  compactExtra: number;
  profileVisible: boolean;
  chartWidth: number;
  plotWidth: number;
  barSpacing: number;
  /** Last logical index that must stay left of the histogram, including displaced overlays. */
  contentEnd?: number;
}): { from: number; to: number } {
  const n = Math.max(0, input.barCount);
  const from = Math.max(0, n - input.lookback);
  const compactTo = n + input.compactExtra;
  if (!input.profileVisible || n <= 0) return { from, to: compactTo };
  const last = Math.max(n - 1, input.contentEnd ?? n - 1);
  const bars = profileRightOffsetBars({
    profileVisible: true,
    chartWidth: input.chartWidth,
    plotWidth: input.plotWidth,
    barSpacing: input.barSpacing,
    compactBars: input.compactExtra + 1,
  });
  return { from, to: Math.max(compactTo, last + bars) };
}

/** Rightmost drawn overlay index, so displaced Ichimoku spans stay clear of the profile. */
export function lastVisibleOverlayIndex(
  times: readonly unknown[],
  candleCount: number,
  lines: ReadonlyArray<readonly { time: unknown }[] | undefined>,
  cloud?: readonly { index: number }[],
): number {
  let last = Math.max(0, candleCount - 1);
  if (cloud) {
    for (const point of cloud) {
      if (point.index > last) last = point.index;
    }
  }
  if (times.length === 0) return last;
  const indexOf = new Map<unknown, number>();
  for (let i = 0; i < times.length; i++) indexOf.set(times[i], i);
  for (const line of lines) {
    if (!line || line.length === 0) continue;
    const idx = indexOf.get(line[line.length - 1]!.time);
    if (idx != null && idx > last) last = idx;
  }
  return last;
}
