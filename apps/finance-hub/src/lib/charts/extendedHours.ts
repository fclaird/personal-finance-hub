import { nyParts } from "@/lib/charts/bars";
import type { ChartTime } from "@/lib/charts/types";

/** Premarket opens at 4:00 AM ET. Regular hours are 9:30 AM–4:00 PM. After-hours ends at 8:00 PM. */
export const PREMARKET_START_MIN = 4 * 60;
export const REGULAR_OPEN_MIN = 9 * 60 + 30;
export const REGULAR_CLOSE_MIN = 16 * 60;
export const AFTER_HOURS_END_MIN = 20 * 60;

export type EquitySession = "premarket" | "regular" | "afterHours" | "closed";

export type SessionShade = {
  start: number;
  end: number;
  kind: "premarket" | "afterHours";
};

export type ShadeRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  kind: SessionShade["kind"];
};

export const EXTENDED_HOURS_STORAGE_KEY = "fh.chart.extendedHours.v1";

/** Classify a bar by its New York start time. Weekends and the overnight gap are closed. */
export function equitySession(tsSec: number): EquitySession {
  const parts = nyParts(tsSec);
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return "closed";
  if (parts.minutes >= PREMARKET_START_MIN && parts.minutes < REGULAR_OPEN_MIN) return "premarket";
  if (parts.minutes >= REGULAR_OPEN_MIN && parts.minutes < REGULAR_CLOSE_MIN) return "regular";
  if (parts.minutes >= REGULAR_CLOSE_MIN && parts.minutes < AFTER_HOURS_END_MIN) return "afterHours";
  return "closed";
}

/** Keep regular-session bars. Calendar bars (string times) pass through. */
export function filterRegularSession<T extends { time: ChartTime }>(bars: readonly T[]): T[] {
  return bars.filter((bar) => typeof bar.time !== "number" || equitySession(bar.time) === "regular");
}

/**
 * One band per extended session. Bars are grouped by New York date and kind,
 * so Friday after-hours does not merge into Monday premarket.
 */
export function extendedSessionShades(bars: readonly { time: ChartTime }[]): SessionShade[] {
  const times = bars
    .map((bar) => bar.time)
    .filter((time): time is number => typeof time === "number" && Number.isFinite(time))
    .sort((a, b) => a - b);
  const shades: Array<SessionShade & { date: string }> = [];
  for (const time of times) {
    const kind = equitySession(time);
    if (kind !== "premarket" && kind !== "afterHours") continue;
    const date = nyParts(time).date;
    const last = shades[shades.length - 1];
    if (last && last.kind === kind && last.date === date) {
      last.end = time;
      continue;
    }
    shades.push({ start: time, end: time, kind, date });
  }
  return shades.map(({ start, end, kind }) => ({ start, end, kind }));
}

/** Pixel rects for session bands. Coordinates outside the plot are clipped. */
export function sessionShadeRects(
  shades: readonly SessionShade[],
  xOf: (time: number) => number | null,
  halfBar: number,
  plotWidth: number,
  plotHeight: number,
): ShadeRect[] {
  if (!(plotWidth > 0) || !(plotHeight > 0)) return [];
  const pad = Number.isFinite(halfBar) && halfBar > 0 ? halfBar : 0;
  const out: ShadeRect[] = [];
  for (const shade of shades) {
    const startX = xOf(shade.start);
    const endX = xOf(shade.end);
    if (startX == null || endX == null || !Number.isFinite(startX) || !Number.isFinite(endX)) continue;
    let left = Math.min(startX, endX) - pad;
    let right = Math.max(startX, endX) + pad;
    if (right <= 0 || left >= plotWidth) continue;
    left = Math.max(0, left);
    right = Math.min(plotWidth, right);
    const width = right - left;
    if (!(width > 0)) continue;
    out.push({ x: left, y: 0, width, height: plotHeight, kind: shade.kind });
  }
  return out;
}

type ExtendedHoursStorage = { getItem(key: string): string | null };

/** Missing or unrecognized values stay on. Only an explicit "0" turns extended hours off. */
export function readExtendedHours(storage: ExtendedHoursStorage): boolean {
  return storage.getItem(EXTENDED_HOURS_STORAGE_KEY) !== "0";
}

export function writeExtendedHours(storage: { setItem(key: string, value: string): void }, enabled: boolean): void {
  storage.setItem(EXTENDED_HOURS_STORAGE_KEY, enabled ? "1" : "0");
}
