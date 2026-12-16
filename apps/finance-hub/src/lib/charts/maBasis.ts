import { sessionDate } from "@/lib/charts/bars";
import { equitySession } from "@/lib/charts/extendedHours";
import { ema, sma } from "@/lib/charts/indicators";
import type { MaBasis, MaType } from "@/lib/charts/indicatorSettings";
import type { ChartInterval, ChartTime } from "@/lib/charts/types";

export type DatedClose = { time: string; close: number };

function mondayKey(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  const day = dt.getUTCDay();
  const delta = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function weekdayMon1(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const day = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  return day === 0 ? 7 : day;
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + days));
  return dt.toISOString().slice(0, 10);
}

function monthEnd(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m ?? 1, 0));
  return dt.toISOString().slice(0, 10);
}

export function chartBarDate(time: ChartTime): string | null {
  if (typeof time === "string" && /^\d{4}-\d{2}-\d{2}$/.test(time)) return time;
  if (typeof time === "number" && Number.isFinite(time)) return sessionDate(time);
  return null;
}

/** Date the average should be read through. Weekly and monthly bars cover the whole period. */
export function maAsOfDate(time: ChartTime, interval: ChartInterval): string | null {
  const date = chartBarDate(time);
  if (!date) return null;
  if (interval === "1wk") return addDays(date, 6);
  if (interval === "1mo") return monthEnd(date);
  return date;
}

/**
 * Weekly closes for a stepped average. The in-progress week (last bar before Friday)
 * is left out so a mid-week print is not treated as that week's close.
 */
export function completedWeeklyCloses(daily: readonly DatedClose[]): DatedClose[] {
  const groups = new Map<string, DatedClose>();
  for (const bar of daily) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bar.time) || !(bar.close > 0)) continue;
    groups.set(mondayKey(bar.time), { time: mondayKey(bar.time), close: bar.close });
  }
  const weeks = [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([, bar]) => bar);
  const last = daily[daily.length - 1];
  if (last && weeks.length > 0 && weekdayMon1(last.time) < 5 && weeks[weeks.length - 1]!.time === mondayKey(last.time)) {
    weeks.pop();
  }
  return weeks;
}

function averageByIndex(closes: readonly number[], period: number, type: MaType): Array<number | null> {
  return type === "ema" ? ema(closes, period) : sma(closes, period);
}

/** One value per daily session, null until `period` daily closes exist. */
export function dailyMaByDate(daily: readonly DatedClose[], period: number, type: MaType): Map<string, number> {
  const rows = daily.filter((bar) => /^\d{4}-\d{2}-\d{2}$/.test(bar.time));
  const values = averageByIndex(rows.map((bar) => bar.close), period, type);
  const out = new Map<string, number>();
  for (let i = 0; i < rows.length; i++) {
    const value = values[i];
    if (value != null) out.set(rows[i]!.time, value);
  }
  return out;
}

/**
 * 200-week (or any weekly) average stepped from completed weeks.
 * Each day reads the average of the last `period` weeks that finished before its own week.
 * Shorter history stays empty rather than plotting a partial window.
 */
export function weeklyMaByDate(daily: readonly DatedClose[], period: number, type: MaType): Map<string, number> {
  const rows = daily.filter((bar) => /^\d{4}-\d{2}-\d{2}$/.test(bar.time));
  const weeks = completedWeeklyCloses(rows);
  const weekValues = averageByIndex(weeks.map((bar) => bar.close), period, type);
  const out = new Map<string, number>();
  if (period < 1) return out;
  for (const bar of rows) {
    const week = mondayKey(bar.time);
    let completed = 0;
    for (const item of weeks) {
      if (item.time < week) completed += 1;
      else break;
    }
    if (completed < period) continue;
    const value = weekValues[completed - 1];
    if (value != null) out.set(bar.time, value);
  }
  return out;
}

/** Latest dated average on or before each chart bar. Missing history stays null. */
export function alignMaToChart(
  times: readonly ChartTime[],
  interval: ChartInterval,
  byDate: ReadonlyMap<string, number>,
): Array<number | null> {
  const dates = [...byDate.keys()].sort();
  let cursor = 0;
  return times.map((time) => {
    const asOf = maAsOfDate(time, interval);
    if (!asOf || dates.length === 0) return null;
    while (cursor + 1 < dates.length && dates[cursor + 1]! <= asOf) cursor += 1;
    const key = dates[cursor];
    if (!key || key > asOf) return null;
    return byDate.get(key) ?? null;
  });
}

export function maBasisOf(basis: MaBasis | undefined): MaBasis {
  return basis === "day" || basis === "week" ? basis : "bar";
}

function sortedDaily(daily: readonly DatedClose[]): DatedClose[] {
  return daily
    .filter((bar) => /^\d{4}-\d{2}-\d{2}$/.test(bar.time) && Number.isFinite(bar.close))
    .slice()
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

function barInstant(time: ChartTime): number | null {
  if (typeof time === "number" && Number.isFinite(time)) return time;
  if (typeof time === "string" && /^\d{4}-\d{2}-\d{2}$/.test(time)) {
    const [y, m, d] = time.split("-").map(Number);
    return Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 1000;
  }
  return null;
}

function groupIndexes(bars: readonly { time: ChartTime }[], keyOf: (time: ChartTime) => string | null): Array<{ key: string; indexes: number[] }> {
  const groups: Array<{ key: string; indexes: number[] }> = [];
  for (let i = 0; i < bars.length; i++) {
    const key = keyOf(bars[i]!.time);
    if (!key) continue;
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.indexes.push(i);
    else groups.push({ key, indexes: [i] });
  }
  return groups;
}

/** Last regular-session bar in the group. Calendar bars use the last one. */
function closeIndex(indexes: readonly number[], bars: readonly { time: ChartTime }[]): number {
  let chosen = indexes[indexes.length - 1]!;
  let sawClose = false;
  for (const index of indexes) {
    const time = bars[index]!.time;
    if (typeof time !== "number") {
      chosen = index;
      sawClose = true;
      continue;
    }
    if (equitySession(time) === "regular") {
      chosen = index;
      sawClose = true;
    }
  }
  return sawClose ? chosen : indexes[indexes.length - 1]!;
}

type SmaAnchor = { t: number; v: number };

function sampleAnchors(bars: readonly { time: ChartTime }[], anchors: readonly SmaAnchor[]): Array<number | null> {
  const out: Array<number | null> = bars.map(() => null);
  if (anchors.length === 0) return out;
  let cursor = 0;
  for (let n = 0; n < bars.length; n++) {
    const t = barInstant(bars[n]!.time);
    if (t == null) continue;
    while (cursor + 1 < anchors.length && anchors[cursor + 1]!.t < t) cursor += 1;
    const left = anchors[cursor]!;
    const right = anchors[cursor + 1];
    if (t < left.t) continue;
    if (!right) {
      if (t === left.t) out[n] = left.v;
      continue;
    }
    if (t > right.t) continue;
    if (right.t === left.t || t === left.t) {
      out[n] = left.v;
      continue;
    }
    if (t === right.t) {
      out[n] = right.v;
      continue;
    }
    const span = (t - left.t) / (right.t - left.t);
    out[n] = left.v + (right.v - left.v) * span;
  }
  return out;
}

function windowMean(closes: readonly number[], end: number, period: number): number | null {
  if (period < 1 || end < period - 1 || end >= closes.length) return null;
  let sum = 0;
  for (let i = end - period + 1; i <= end; i++) sum += closes[i]!;
  return sum / period;
}

/**
 * Intraday daily SMA drawn as straight lines between session-close anchors.
 * A finished session runs from the previous close's SMA to that session's true daily SMA.
 * The current session runs from yesterday's SMA to the rolling value at the latest bar.
 * Bars before the first full window stay null.
 */
export function interpolatedDailySma(
  bars: readonly { time: ChartTime; close: number }[],
  daily: readonly DatedClose[],
  period: number,
): Array<number | null> {
  if (period < 1 || bars.length === 0) return bars.map(() => null);
  const days = sortedDaily(daily);
  const closes = days.map((bar) => bar.close);
  const groups = groupIndexes(bars, chartBarDate);
  if (groups.length === 0) return bars.map(() => null);
  const current = groups[groups.length - 1]!.key;
  const anchors: SmaAnchor[] = [];
  for (const group of groups) {
    if (group.key === current) {
      const latest = bars[group.indexes[group.indexes.length - 1]!]!;
      const t = barInstant(latest.time);
      if (t == null || !Number.isFinite(latest.close)) break;
      let prior = 0;
      while (prior < days.length && days[prior]!.time < current) prior += 1;
      if (prior < period - 1) break;
      let sum = 0;
      for (let i = prior - (period - 1); i < prior; i++) sum += closes[i]!;
      anchors.push({ t, v: (sum + latest.close) / period });
      break;
    }
    const dayIndex = days.findIndex((bar) => bar.time === group.key);
    const sma = windowMean(closes, dayIndex, period);
    if (sma == null) continue;
    const t = barInstant(bars[closeIndex(group.indexes, bars)]!.time);
    if (t == null) continue;
    anchors.push({ t, v: sma });
  }
  return sampleAnchors(bars, anchors);
}

function weeklyCloseSeries(daily: readonly DatedClose[]): DatedClose[] {
  const order: string[] = [];
  const close = new Map<string, number>();
  for (const bar of sortedDaily(daily)) {
    const key = mondayKey(bar.time);
    if (!close.has(key)) order.push(key);
    close.set(key, bar.close);
  }
  return order.map((time) => ({ time, close: close.get(time)! }));
}

/**
 * Weekly SMA drawn as straight lines between week-close anchors.
 * A finished week runs from the previous week's SMA to that week's true SMA.
 * The current week runs from the last finished week's SMA to the rolling value at the latest bar.
 */
export function interpolatedWeeklySma(
  bars: readonly { time: ChartTime; close: number }[],
  daily: readonly DatedClose[],
  period: number,
): Array<number | null> {
  if (period < 1 || bars.length === 0) return bars.map(() => null);
  const weeks = weeklyCloseSeries(daily);
  const closes = weeks.map((bar) => bar.close);
  const groups = groupIndexes(bars, (time) => {
    const day = chartBarDate(time);
    return day ? mondayKey(day) : null;
  });
  if (groups.length === 0) return bars.map(() => null);
  const current = groups[groups.length - 1]!.key;
  const anchors: SmaAnchor[] = [];
  for (const group of groups) {
    if (group.key === current) {
      const latest = bars[group.indexes[group.indexes.length - 1]!]!;
      const t = barInstant(latest.time);
      if (t == null || !Number.isFinite(latest.close)) break;
      let prior = 0;
      while (prior < weeks.length && weeks[prior]!.time < current) prior += 1;
      if (prior < period - 1) break;
      let sum = 0;
      for (let i = prior - (period - 1); i < prior; i++) sum += closes[i]!;
      anchors.push({ t, v: (sum + latest.close) / period });
      break;
    }
    const weekIndex = weeks.findIndex((bar) => bar.time === group.key);
    const sma = windowMean(closes, weekIndex, period);
    if (sma == null) continue;
    const t = barInstant(bars[closeIndex(group.indexes, bars)]!.time);
    if (t == null) continue;
    anchors.push({ t, v: sma });
  }
  return sampleAnchors(bars, anchors);
}
