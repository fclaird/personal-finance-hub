import { futureTimes, previousRegularBar } from "@/lib/charts/bars";
import type { ChartInterval, ChartTime } from "@/lib/charts/types";

/** About six months of sessions. Intraday uses the same calendar span in that bar size. */
const FUTURE_SESSIONS = 126;

export function sessionBarsPerDay(interval: ChartInterval): number {
  if (interval === "5m") return 78;
  if (interval === "15m") return 26;
  if (interval === "60m") return 7;
  return 1;
}

/** Empty bars after the last series point so the chart can scroll months ahead. */
export function futureWhitespaceBars(interval: ChartInterval): number {
  if (interval === "1wk") return 26;
  if (interval === "1mo") return 6;
  if (interval === "1d") return FUTURE_SESSIONS;
  return FUTURE_SESSIONS * sessionBarsPerDay(interval);
}

function sameTime(a: ChartTime, b: ChartTime): boolean {
  return a === b;
}

function isAfter(a: ChartTime, b: ChartTime): boolean {
  if (typeof a === "number" && typeof b === "number") return a > b;
  if (typeof a === "string" && typeof b === "string") return a > b;
  return false;
}

/** The session bar `barsAhead` steps after `last`. Zero stays on `last`. */
export function timeBarsAhead(last: ChartTime, interval: ChartInterval, barsAhead: number): ChartTime | null {
  if (!Number.isFinite(barsAhead) || barsAhead < 0) return null;
  if (barsAhead === 0) return last;
  const seq = futureTimes(last, interval, Math.round(barsAhead));
  return seq[seq.length - 1] ?? null;
}

function previousBusinessDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  let dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  for (let i = 0; i < 7; i++) {
    dt = new Date(dt.getTime() - 24 * 60 * 60 * 1000);
    const wd = dt.getUTCDay();
    if (wd !== 0 && wd !== 6) return dt.toISOString().slice(0, 10);
  }
  return dt.toISOString().slice(0, 10);
}

function timeBarsBehind(last: ChartTime, interval: ChartInterval, bars: number): ChartTime | null {
  if (bars === 0) return last;
  if (interval === "1d" && typeof last === "string") {
    let cursor = last;
    for (let i = 0; i < bars; i++) cursor = previousBusinessDay(cursor);
    return cursor;
  }
  if (interval === "1wk" && typeof last === "string") {
    const [y, m, d] = last.split("-").map(Number);
    const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) - 7 * bars));
    return dt.toISOString().slice(0, 10);
  }
  if (interval === "1mo" && typeof last === "string") {
    const [y, m, d] = last.split("-").map(Number);
    const dt = new Date(Date.UTC(y!, (m ?? 1) - 1 - bars, d ?? 1));
    return dt.toISOString().slice(0, 10);
  }
  if (typeof last !== "number") return null;
  const step = interval === "5m" ? 5 : interval === "15m" ? 15 : 60;
  let cursor = last;
  for (let i = 0; i < bars; i++) {
    const prev = previousRegularBar(cursor, step);
    if (!(prev < cursor)) break;
    cursor = prev;
  }
  return cursor;
}

/** Move a drawing time by whole session bars. Positive goes into the future. */
export function shiftDrawTime(time: ChartTime, interval: ChartInterval, bars: number): ChartTime | null {
  const steps = Math.trunc(bars);
  if (steps === 0) return time;
  if (steps > 0) return timeBarsAhead(time, interval, steps);
  return timeBarsBehind(time, interval, -steps);
}

/**
 * Logical index on the time scale, where `lastIndex` is the last series point.
 * Indexes past that point step the session calendar instead of sticking on the last bar.
 */
export function drawTimeFromLogical(times: readonly ChartTime[], logical: number, interval: ChartInterval): ChartTime | null {
  if (!Number.isFinite(logical) || times.length === 0) return null;
  const lastIndex = times.length - 1;
  if (logical <= lastIndex) {
    const idx = Math.max(0, Math.min(lastIndex, Math.round(logical)));
    return times[idx] ?? null;
  }
  const ahead = Math.min(futureWhitespaceBars(interval), Math.max(1, Math.round(logical - lastIndex)));
  return timeBarsAhead(times[lastIndex]!, interval, ahead);
}

/** How many session bars `time` sits after `origin`. Null when `time` is earlier. */
export function barsAfterOrigin(origin: ChartTime, time: ChartTime, interval: ChartInterval): number | null {
  if (sameTime(origin, time)) return 0;
  if (!isAfter(time, origin)) return null;
  const max = futureWhitespaceBars(interval);
  let cursor = origin;
  for (let i = 1; i <= max; i++) {
    const next = futureTimes(cursor, interval, 1)[0];
    if (next == null || sameTime(next, cursor)) return null;
    if (sameTime(next, time) || isAfter(next, time)) return i;
    cursor = next;
  }
  return max;
}
