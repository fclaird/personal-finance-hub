import { sessionDate } from "@/lib/charts/bars";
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
