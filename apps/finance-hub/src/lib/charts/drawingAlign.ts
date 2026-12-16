import { sessionDate, zonedUtcSeconds } from "@/lib/charts/bars";
import type { ChartTime } from "@/lib/charts/types";

/**
 * Bar index of a drawing anchor on this chart.
 * Daily dates land on that session's first intraday bar, and a unix time lands on its New York session date.
 * Times outside the series extrapolate so a line can run off the left or right edge.
 */
export function drawingBarIndex(time: ChartTime, bars: readonly { time: ChartTime }[]): number | null {
  if (bars.length === 0) return null;
  const intraday = typeof bars[0]!.time === "number";
  if (intraday) {
    if (typeof time === "string") {
      const session = firstBarOfSession(time, bars);
      if (session != null) return session;
      const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(time);
      if (!parts) return null;
      const open = zonedUtcSeconds(Number(parts[1]), Number(parts[2]), Number(parts[3]), 9, 30);
      return interpolate(open, numericKeys(bars));
    }
    if (typeof time === "number" && Number.isFinite(time)) {
      const sec = time > 1e12 ? time / 1000 : time;
      return interpolate(sec, numericKeys(bars));
    }
    return null;
  }
  const day = typeof time === "string" ? time : sessionDate(time > 1e12 ? time / 1000 : time);
  return indexOnDayScale(day, bars);
}

function numericKeys(bars: readonly { time: ChartTime }[]): number[] {
  const keys: number[] = [];
  for (const bar of bars) {
    keys.push(typeof bar.time === "number" ? bar.time : Number.NaN);
  }
  return keys;
}

function firstBarOfSession(day: string, bars: readonly { time: ChartTime }[]): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  for (let i = 0; i < bars.length; i++) {
    const time = bars[i]!.time;
    if (typeof time === "number" && sessionDate(time) === day) return i;
  }
  return null;
}

function dayNumber(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000;
}

function indexOnDayScale(iso: string, bars: readonly { time: ChartTime }[]): number | null {
  const target = dayNumber(iso);
  if (target == null) return null;
  const keys: number[] = [];
  for (const bar of bars) {
    if (typeof bar.time !== "string") return null;
    const key = dayNumber(bar.time);
    if (key == null) return null;
    keys.push(key);
  }
  return interpolate(target, keys);
}

function interpolate(target: number, keys: readonly number[]): number | null {
  if (keys.length === 0 || keys.some((key) => !Number.isFinite(key))) return null;
  if (keys.length === 1) return 0;
  const first = keys[0]!;
  if (target <= first) {
    const span = keys[1]! - first;
    return span === 0 ? 0 : (target - first) / span;
  }
  const last = keys.length - 1;
  const end = keys[last]!;
  if (target >= end) {
    const span = end - keys[last - 1]!;
    return span === 0 ? last : last + (target - end) / span;
  }
  let lo = 0;
  let hi = last;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (keys[mid]! <= target) lo = mid;
    else hi = mid;
  }
  const span = keys[hi]! - keys[lo]!;
  return span === 0 ? lo : lo + (target - keys[lo]!) / span;
}
