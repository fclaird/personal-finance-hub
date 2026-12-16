import { futureTimes, isIntradayInterval, regularSessionKey, sessionDate } from "@/lib/charts/bars";
import { futureWhitespaceBars } from "@/lib/charts/futureDraw";
import { bollinger, bullMarketSupportBand, ema, ichimoku, sessionVwap, sma, type Num } from "@/lib/charts/indicators";
import { alignMaToChart, dailyMaByDate, interpolatedDailySma, interpolatedWeeklySma, maBasisOf, weeklyMaByDate, type DatedClose } from "@/lib/charts/maBasis";
import type { IndicatorSettings, MaSetting } from "@/lib/charts/indicatorSettings";
import { CANDLE_DOWN, CANDLE_UP } from "@/lib/charts/palette";
import type { ChartCandle, ChartInterval, ChartTime } from "@/lib/charts/types";

export type LinePoint = { time: ChartTime; value: number };

export type CloudPoint = { index: number; time: ChartTime; a: number; b: number };

export type BandPoint = { index: number; time: ChartTime; upper: number; lower: number };

export type LegendValues = {
  bar: ChartCandle | null;
  change: number | null;
  changePct: number | null;
  mas: Num[];
  conversion: Num;
  base: Num;
  spanA: Num;
  spanB: Num;
  lagging: Num;
  leadingA: Num;
  leadingB: Num;
  bbMid: Num;
  bbUp: Num;
  bbLo: Num;
  bmsbSma: Num;
  bmsbEma: Num;
  vwap: Num;
};

export type ChartModel = {
  times: ChartTime[];
  candles: ChartCandle[];
  candleData: Array<{ time: ChartTime; open?: number; high?: number; low?: number; close?: number }>;
  volume: Array<{ time: ChartTime; value: number; color: string; up: boolean }>;
  mas: LinePoint[][];
  conversion: LinePoint[];
  base: LinePoint[];
  spanA: LinePoint[];
  spanB: LinePoint[];
  lagging: LinePoint[];
  cloud: CloudPoint[];
  bbMid: LinePoint[];
  bbUp: LinePoint[];
  bbLo: LinePoint[];
  bbFill: BandPoint[];
  bmsbSma: LinePoint[];
  bmsbEma: LinePoint[];
  bmsbFill: BandPoint[];
  vwap: LinePoint[];
  valuesAt: (index: number | null) => LegendValues;
};

function timeAfter(prev: ChartTime, next: ChartTime): boolean {
  if (typeof prev === "number" && typeof next === "number") return Number.isFinite(next) && next > prev;
  if (typeof prev === "string" && typeof next === "string") return next > prev;
  return false;
}

/** Drop a future bar that is not strictly after the previous one, so setData cannot throw. */
function validTime(time: ChartTime): boolean {
  return typeof time === "number" ? Number.isFinite(time) : /^\d{4}-\d{2}-\d{2}$/.test(time);
}

/** Keep one time type and a strictly increasing clock. Later duplicates are dropped. */
function appendIncreasing(base: ChartTime[], extra: ChartTime[]): ChartTime[] {
  const out: ChartTime[] = [];
  for (const time of base.concat(extra)) {
    if (!validTime(time)) continue;
    const prev = out[out.length - 1];
    if (prev != null && typeof prev !== typeof time) continue;
    if (prev == null || timeAfter(prev, time)) out.push(time);
  }
  return out;
}

function cleanCandles(candles: readonly ChartCandle[]): ChartCandle[] {
  const out: ChartCandle[] = [];
  for (const bar of candles) {
    if (!validTime(bar.time)) continue;
    if (![bar.open, bar.high, bar.low, bar.close, bar.volume].every((n) => typeof n === "number" && Number.isFinite(n))) continue;
    const prev = out[out.length - 1];
    if (prev && !timeAfter(prev.time, bar.time)) continue;
    out.push(bar);
  }
  return out;
}

function at(values: readonly Num[], index: number): Num {
  if (index < 0 || index >= values.length) return null;
  return values[index] ?? null;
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

function extendFuture(last: ChartTime, interval: ChartInterval, count: number, until: string | null): ChartTime[] {
  const future: ChartTime[] = count > 0 ? futureTimes(last, interval, count) : [];
  if (!until || isIntradayInterval(interval)) return future;
  let guard = 0;
  while ((future.length === 0 || String(future[future.length - 1]) < until) && guard < 400) {
    const cursor = future.length ? future[future.length - 1]! : last;
    const next = futureTimes(cursor, interval, 1)[0];
    if (next == null || String(next) === String(cursor)) break;
    future.push(next);
    guard += 1;
  }
  return future;
}

function datedCloses(bars: readonly ChartCandle[]): DatedClose[] {
  return bars
    .filter((bar): bar is ChartCandle & { time: string } => typeof bar.time === "string" && bar.close > 0)
    .map((bar) => ({ time: bar.time, close: bar.close }));
}

function maSeries(
  line: MaSetting,
  candles: readonly ChartCandle[],
  times: readonly ChartTime[],
  interval: ChartInterval,
  daily: readonly ChartCandle[] | null,
): Num[] {
  const closes = candles.map((bar) => bar.close);
  const basis = maBasisOf(line.basis);
  if (basis === "bar") return line.type === "ema" ? ema(closes, line.period) : sma(closes, line.period);
  const source = daily && daily.length > 0 ? daily : interval === "1d" ? candles : [];
  const dated = datedCloses(source);
  if (dated.length === 0) return candles.map(() => null);
  const chartBars = candles.map((bar) => ({ time: bar.time, close: bar.close }));
  if (line.type === "sma" && basis === "day" && isIntradayInterval(interval)) {
    return interpolatedDailySma(chartBars, dated, line.period);
  }
  if (line.type === "sma" && basis === "week" && (isIntradayInterval(interval) || interval === "1d")) {
    return interpolatedWeeklySma(chartBars, dated, line.period);
  }
  const byDate = basis === "week" ? weeklyMaByDate(dated, line.period, line.type) : dailyMaByDate(dated, line.period, line.type);
  return alignMaToChart(times.slice(0, candles.length), interval, byDate);
}

export function buildChartModel(
  candles: readonly ChartCandle[],
  interval: ChartInterval,
  settings: IndicatorSettings,
  expiryUntil: string | null = null,
  dailyBars: readonly ChartCandle[] | null = null,
): ChartModel {
  const rows = cleanCandles(candles);
  const displacement = settings.ichimoku.displacement;
  const last = rows.length ? rows[rows.length - 1]!.time : null;
  const horizon = Math.max(displacement, futureWhitespaceBars(interval));
  const future = last == null ? [] : extendFuture(last, interval, horizon, settings.book.visible ? expiryUntil : null);
  const times = appendIncreasing(
    rows.map((bar) => bar.time),
    future,
  );
  const closes = rows.map((bar) => bar.close);
  const maValues = settings.ma.map((ma) => maSeries(ma, rows, times, interval, dailyBars));
  const ichi = ichimoku(
    rows,
    settings.ichimoku.conversion,
    settings.ichimoku.base,
    settings.ichimoku.span,
    displacement,
  );
  const bands = bollinger(closes, settings.bb.period, settings.bb.mult);
  const weeklyOk = rows.every((bar) => typeof bar.time === "string");
  const bmsb = weeklyOk
    ? bullMarketSupportBand(
        rows.map((bar) => ({ time: String(bar.time), close: bar.close })),
        settings.bmsb.smaPeriod,
        settings.bmsb.emaPeriod,
      )
    : { sma: rows.map(() => null), ema: rows.map(() => null) };
  const vwapValues = isIntradayInterval(interval)
    ? sessionVwap(
        rows.map((bar) => ({
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          session: typeof bar.time === "number" ? regularSessionKey(bar.time) : null,
        })),
      )
    : rows.map(() => null);

  const cloud: CloudPoint[] = [];
  for (let i = 0; i < times.length; i++) {
    const a = ichi.spanA[i];
    const b = ichi.spanB[i];
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
    cloud.push({ index: i, time: times[i]!, a, b });
  }
  const bbFill: BandPoint[] = [];
  const bmsbFill: BandPoint[] = [];
  for (let i = 0; i < rows.length; i++) {
    const up = bands.upper[i];
    const lo = bands.lower[i];
    if (up != null && lo != null) bbFill.push({ index: i, time: times[i]!, upper: up, lower: lo });
    const hi = bmsb.sma[i];
    const loE = bmsb.ema[i];
    if (hi != null && loE != null) bmsbFill.push({ index: i, time: times[i]!, upper: Math.max(hi, loE), lower: Math.min(hi, loE) });
  }

  const up = settings.volume.up || CANDLE_UP;
  const down = settings.volume.down || CANDLE_DOWN;

  function valuesAt(index: number | null): LegendValues {
    const i = index == null ? rows.length - 1 : index;
    const bar = i >= 0 && i < rows.length ? rows[i]! : null;
    const prev = i > 0 && i < rows.length ? rows[i - 1]! : null;
    const change = bar && prev ? bar.close - prev.close : null;
    const changePct = change != null && prev && prev.close !== 0 ? (change / prev.close) * 100 : null;
    return {
      bar,
      change,
      changePct,
      mas: maValues.map((series) => at(series, i)),
      conversion: at(ichi.conversion, i),
      base: at(ichi.base, i),
      spanA: at(ichi.spanA, i),
      spanB: at(ichi.spanB, i),
      lagging: at(ichi.lagging, i),
      leadingA: at(ichi.spanARaw, i),
      leadingB: at(ichi.spanBRaw, i),
      bbMid: at(bands.middle, i),
      bbUp: at(bands.upper, i),
      bbLo: at(bands.lower, i),
      bmsbSma: at(bmsb.sma, i),
      bmsbEma: at(bmsb.ema, i),
      vwap: at(vwapValues, i),
    };
  }

  return {
    times,
    candles: [...rows],
    candleData: times.map((time, i) => {
      const bar = rows[i];
      if (!bar || bar.time !== time) return { time };
      return { time, open: bar.open, high: bar.high, low: bar.low, close: bar.close };
    }),
    volume: rows.map((bar) => {
      const rising = bar.close >= bar.open;
      return {
        time: bar.time,
        value: bar.volume,
        color: rising ? up : down,
        up: rising,
      };
    }),
    mas: maValues.map((series) => pointsFrom(series, times)),
    conversion: pointsFrom(ichi.conversion, times),
    base: pointsFrom(ichi.base, times),
    spanA: pointsFrom(ichi.spanA, times),
    spanB: pointsFrom(ichi.spanB, times),
    lagging: pointsFrom(ichi.lagging, times),
    cloud,
    bbMid: pointsFrom(bands.middle, times),
    bbUp: pointsFrom(bands.upper, times),
    bbLo: pointsFrom(bands.lower, times),
    bbFill,
    bmsbSma: pointsFrom(bmsb.sma, times),
    bmsbEma: pointsFrom(bmsb.ema, times),
    bmsbFill,
    vwap: pointsFrom(vwapValues, times),
    valuesAt,
  };
}

export function candlesFitInterval(candles: readonly { time: ChartTime }[], interval: ChartInterval): boolean {
  if (candles.length === 0) return false;
  const intraday = isIntradayInterval(interval);
  return candles.every((bar) => (intraday ? typeof bar.time === "number" && Number.isFinite(bar.time) : typeof bar.time === "string"));
}

/** Problems that would make Lightweight Charts throw on setData. Empty means the series can be applied. */
export function seriesProblems(model: ChartModel, interval: ChartInterval): string[] {
  const problems: string[] = [];
  const intraday = isIntradayInterval(interval);
  let prev: ChartTime | null = null;
  const seen = new Set<string>();
  for (const time of model.times) {
    const key = String(time);
    if (seen.has(key)) problems.push(`duplicate ${key}`);
    seen.add(key);
    if (typeof time === "number" && !Number.isFinite(time)) problems.push("NaN time");
    if (intraday && typeof time !== "number") problems.push(`intraday time ${key}`);
    if (!intraday && typeof time !== "string") problems.push(`calendar time ${key}`);
    if (prev != null && !timeAfter(prev, time) && typeof prev === typeof time) problems.push(`not increasing ${String(prev)} -> ${key}`);
    prev = time;
  }
  if (model.candleData.length !== model.times.length) problems.push("candle length");
  for (const point of model.spanA) {
    if (!seen.has(String(point.time))) problems.push(`span off scale ${String(point.time)}`);
  }
  return problems;
}

export type ExpiryGuide = { time: ChartTime; label: string };

function withinDays(time: string, expiry: string, days: number): boolean {
  const t = Date.parse(`${time}T00:00:00Z`);
  const e = Date.parse(`${expiry}T00:00:00Z`);
  if (!Number.isFinite(t) || !Number.isFinite(e)) return false;
  const delta = (e - t) / 86_400_000;
  return delta >= 0 && delta <= days;
}

/**
 * Where a vertical expiry line belongs.
 * Daily bars use the session date (or the prior session when expiry falls on a weekend).
 * Intraday bars use the first bar of that New York date, which is the 9:30 open once the
 * date is only in the future whitespace. A date the scale never reaches is omitted so the
 * line is not pinned to the last real candle.
 */
export function expiryGuide(
  times: readonly ChartTime[],
  interval: ChartInterval,
  expiry: string,
): ExpiryGuide | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return null;
  const label = expiry.slice(5);
  if (isIntradayInterval(interval)) {
    for (const time of times) {
      if (typeof time === "number" && sessionDate(time) === expiry) return { time, label };
    }
    return null;
  }
  if (times.includes(expiry)) return { time: expiry, label };
  let best: string | null = null;
  for (const time of times) {
    if (typeof time !== "string") continue;
    if (time <= expiry && (best == null || time > best)) best = time;
  }
  if (best && withinDays(best, expiry, 4)) return { time: best, label };
  return null;
}
