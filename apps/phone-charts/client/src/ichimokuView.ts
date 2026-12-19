import { futureTimes } from "@/lib/charts/bars";
import { futureWhitespaceBars } from "@/lib/charts/futureDraw";
import { ichimoku, type Num } from "@/lib/charts/indicators";
import type { CloudPoint, LinePoint } from "@/lib/charts/model";
import type { ChartCandle, ChartInterval, ChartTime } from "@/lib/charts/types";
import { resolvePhoneIchimoku } from "@/lib/phoneCharts/ichimoku";
import type { PhoneIchimoku } from "@/lib/phoneCharts/protocol";

/** Overlay series must not widen the candle price scale. */
export function phoneOverlayAutoscale(): null {
  return null;
}

export type PhoneIchimokuView = {
  settings: PhoneIchimoku;
  times: ChartTime[];
  candleData: Array<{ time: ChartTime; open?: number; high?: number; low?: number; close?: number }>;
  conversion: LinePoint[];
  base: LinePoint[];
  spanA: LinePoint[];
  spanB: LinePoint[];
  lagging: LinePoint[];
  cloud: CloudPoint[];
  futureCount: number;
};

function timeAfter(prev: ChartTime, next: ChartTime): boolean {
  if (typeof prev === "number" && typeof next === "number") return Number.isFinite(next) && next > prev;
  if (typeof prev === "string" && typeof next === "string") return next > prev;
  return false;
}

function validTime(time: ChartTime): boolean {
  return typeof time === "number" ? Number.isFinite(time) : /^\d{4}-\d{2}-\d{2}$/.test(time);
}

function pointsFrom(values: readonly Num[], times: readonly ChartTime[]): LinePoint[] {
  const out: LinePoint[] = [];
  const n = Math.min(values.length, times.length);
  let prev: ChartTime | null = null;
  for (let i = 0; i < n; i++) {
    const value = values[i];
    const time = times[i];
    if (time == null || value == null || !Number.isFinite(value) || !validTime(time)) continue;
    if (prev != null && !timeAfter(prev, time)) continue;
    out.push({ time, value });
    prev = time;
  }
  return out;
}

function extendFuture(last: ChartTime, interval: ChartInterval, count: number): ChartTime[] {
  return count > 0 ? futureTimes(last, interval, count) : [];
}

/**
 * Ichimoku lines and cloud for the phone chart.
 * Senkou Span A/B sit `displacement` bars ahead, including future whitespace past the last candle.
 */
export function buildPhoneIchimokuView(
  bars: readonly ChartCandle[],
  interval: ChartInterval,
  raw: unknown = null,
): PhoneIchimokuView {
  const settings = resolvePhoneIchimoku(raw);
  const last = bars.length ? bars[bars.length - 1]!.time : null;
  const horizon = Math.max(settings.displacement, futureWhitespaceBars(interval));
  const future = last == null ? [] : extendFuture(last, interval, horizon);
  const times: ChartTime[] = [];
  for (const time of bars.map((bar) => bar.time).concat(future)) {
    if (!validTime(time)) continue;
    const prev = times[times.length - 1];
    if (prev != null && typeof prev !== typeof time) continue;
    if (prev == null || timeAfter(prev, time)) times.push(time);
  }
  const ichi = ichimoku(bars, settings.conversion, settings.base, settings.span, settings.displacement);
  const cloud: CloudPoint[] = [];
  for (let i = 0; i < times.length; i++) {
    const a = ichi.spanA[i];
    const b = ichi.spanB[i];
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
    cloud.push({ index: i, time: times[i]!, a, b });
  }
  return {
    settings,
    times,
    candleData: times.map((time, i) => {
      const bar = bars[i];
      if (!bar || bar.time !== time) return { time };
      return { time, open: bar.open, high: bar.high, low: bar.low, close: bar.close };
    }),
    conversion: pointsFrom(ichi.conversion, times),
    base: pointsFrom(ichi.base, times),
    spanA: pointsFrom(ichi.spanA, times),
    spanB: pointsFrom(ichi.spanB, times),
    lagging: pointsFrom(ichi.lagging, times),
    cloud,
    futureCount: Math.max(0, times.length - bars.length),
  };
}

/** Phone Cloud toggle is the master. Desktop part flags still hide a single line. */
export function phoneIchimokuLineOn(masterOn: boolean, part: boolean): boolean {
  return masterOn && part;
}

export function phoneIchimokuCloudOn(settings: PhoneIchimoku, masterOn: boolean): boolean {
  return masterOn && settings.cloudVisible;
}
