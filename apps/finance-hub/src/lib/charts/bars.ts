import type { ChartCandle, ChartInterval } from "@/lib/charts/types";

const OPEN_MIN = 9 * 60 + 30;
const CLOSE_MIN = 16 * 60;

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1 + months, d ?? 1));
  return dt.toISOString().slice(0, 10);
}

function weekdayUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

export function addBusinessDays(iso: string, days: number): string {
  let cursor = iso;
  let left = Math.max(0, days);
  while (left > 0) {
    cursor = addDaysIso(cursor, 1);
    const wd = weekdayUtc(cursor);
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return cursor;
}

const sessionDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function sessionDate(tsSec: number, timeZone = "America/New_York"): string {
  const when = new Date(tsSec * 1000);
  if (timeZone === "America/New_York") return sessionDateFormatter.format(when);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(when);
}

export type NyParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  minutes: number;
  weekday: string;
  date: string;
};

const EMPTY_NY: NyParts = {
  year: 1970,
  month: 1,
  day: 1,
  hour: 0,
  minute: 0,
  minutes: 0,
  weekday: "Thu",
  date: "1970-01-01",
};

const nyFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
  hourCycle: "h23",
});

export function nyParts(tsSec: number): NyParts {
  if (!Number.isFinite(tsSec)) return EMPTY_NY;
  const map: Record<string, string> = {};
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = nyFormatter.formatToParts(new Date(tsSec * 1000));
  } catch {
    return EMPTY_NY;
  }
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const minute = Number(map.minute);
  const date = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    minutes: hour * 60 + minute,
    weekday: map.weekday ?? "",
    date,
  };
}

/** UTC unix seconds for a New York civil time. */
export function zonedUtcSeconds(year: number, month: number, day: number, hour: number, minute: number): number {
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  let utc = desired;
  for (let i = 0; i < 3; i++) {
    const got = nyParts(Math.round(utc / 1000));
    const gotMs = Date.UTC(got.year, got.month - 1, got.day, got.hour, got.minute);
    const next = utc - (gotMs - desired);
    if (next === utc) break;
    utc = next;
  }
  return Math.round(utc / 1000);
}

function addCalendarDays(year: number, month: number, day: number, days: number) {
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
}

function nextWeekday(year: number, month: number, day: number) {
  let y = year;
  let m = month;
  let d = day;
  for (let i = 0; i < 6; i++) {
    const n = addCalendarDays(y, m, d, 1);
    y = n.year;
    m = n.month;
    d = n.day;
    const wd = nyParts(zonedUtcSeconds(y, m, d, 12, 0)).weekday;
    if (wd !== "Sat" && wd !== "Sun") return { year: y, month: m, day: d };
  }
  return { year: y, month: m, day: d };
}

/**
 * Next regular-session bar open strictly after `tsSec`.
 * The grid is anchored at 9:30 America/New_York and steps `stepMin` minutes.
 * A forming bar whose clock is off that grid (seconds, or a mid-bar print)
 * still advances to the following grid time, never back onto the current one.
 */
export function nextRegularBar(tsSec: number, stepMin: number): number {
  if (!Number.isFinite(tsSec)) return tsSec;
  const stepSec = Math.max(1, Math.round(stepMin)) * 60;
  const sessionSec = (CLOSE_MIN - OPEN_MIN) * 60;
  let cursor = tsSec;
  for (let guard = 0; guard < 8; guard++) {
    const p = nyParts(cursor);
    const weekend = p.weekday === "Sat" || p.weekday === "Sun";
    if (weekend || p.minutes >= CLOSE_MIN) {
      const n = nextWeekday(p.year, p.month, p.day);
      const open = zonedUtcSeconds(n.year, n.month, n.day, 9, 30);
      if (open > tsSec) return open;
      cursor = open;
      continue;
    }
    const open = zonedUtcSeconds(p.year, p.month, p.day, 9, 30);
    if (open > tsSec) return open;
    const steps = Math.floor((tsSec - open) / stepSec) + 1;
    const next = open + steps * stepSec;
    if (next > tsSec && next < open + sessionSec) return next;
    cursor = open + sessionSec;
  }
  return tsSec + stepSec;
}

function previousWeekday(year: number, month: number, day: number) {
  let y = year;
  let m = month;
  let d = day;
  for (let i = 0; i < 6; i++) {
    const n = addCalendarDays(y, m, d, -1);
    y = n.year;
    m = n.month;
    d = n.day;
    const wd = nyParts(zonedUtcSeconds(y, m, d, 12, 0)).weekday;
    if (wd !== "Sat" && wd !== "Sun") return { year: y, month: m, day: d };
  }
  return { year: y, month: m, day: d };
}

/** Previous regular-session bar open strictly before `tsSec`, on the same 9:30 grid. */
export function previousRegularBar(tsSec: number, stepMin: number): number {
  if (!Number.isFinite(tsSec)) return tsSec;
  const stepSec = Math.max(1, Math.round(stepMin)) * 60;
  const sessionSec = (CLOSE_MIN - OPEN_MIN) * 60;
  const lastOf = (open: number) => open + Math.floor((sessionSec - 1) / stepSec) * stepSec;
  let cursor = tsSec;
  for (let guard = 0; guard < 8; guard++) {
    const p = nyParts(cursor);
    const weekend = p.weekday === "Sat" || p.weekday === "Sun";
    const open = zonedUtcSeconds(p.year, p.month, p.day, 9, 30);
    if (weekend || p.minutes < OPEN_MIN || open >= tsSec) {
      const n = previousWeekday(p.year, p.month, p.day);
      const prevOpen = zonedUtcSeconds(n.year, n.month, n.day, 9, 30);
      const last = lastOf(prevOpen);
      if (last < tsSec) return last;
      cursor = prevOpen;
      continue;
    }
    const steps = Math.floor((tsSec - open - 1) / stepSec);
    const prev = open + Math.max(0, steps) * stepSec;
    if (prev < tsSec && prev >= open) return prev;
    cursor = open;
  }
  return tsSec - stepSec;
}

/** NY session date while the bar is inside 9:30–16:00, otherwise null. */
export function regularSessionKey(tsSec: number): string | null {
  const p = nyParts(tsSec);
  if (p.weekday === "Sat" || p.weekday === "Sun") return null;
  if (p.minutes < OPEN_MIN || p.minutes >= CLOSE_MIN) return null;
  return p.date;
}

export function futureTimes(last: ChartCandle["time"], interval: ChartInterval, count: number): Array<ChartCandle["time"]> {
  const out: Array<ChartCandle["time"]> = [];
  if (count <= 0) return out;
  const calendar = interval === "1d" || interval === "1wk" || interval === "1mo";
  if (calendar && (typeof last !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(last))) return out;
  if (!calendar && (typeof last !== "number" || !Number.isFinite(last))) return out;
  if (interval === "1d") {
    let cursor = String(last);
    for (let i = 0; i < count; i++) {
      cursor = addBusinessDays(cursor, 1);
      out.push(cursor);
    }
    return out;
  }
  if (interval === "1wk") {
    let cursor = String(last);
    for (let i = 0; i < count; i++) {
      cursor = addDaysIso(cursor, 7);
      out.push(cursor);
    }
    return out;
  }
  if (interval === "1mo") {
    let cursor = String(last);
    for (let i = 0; i < count; i++) {
      cursor = addMonthsIso(cursor, 1);
      out.push(cursor);
    }
    return out;
  }
  const step = interval === "5m" ? 5 : interval === "15m" ? 15 : 60;
  let cursor = Number(last);
  for (let i = 0; i < count; i++) {
    const next = nextRegularBar(cursor, step);
    if (!(typeof next === "number" && next > cursor)) break;
    cursor = next;
    out.push(cursor);
  }
  return out;
}

export function aggregateCandles(candles: readonly ChartCandle[], interval: "1wk" | "1mo"): ChartCandle[] {
  const groups = new Map<string, ChartCandle>();
  for (const bar of candles) {
    if (typeof bar.time !== "string") continue;
    const key = interval === "1wk" ? mondayOf(bar.time) : `${bar.time.slice(0, 7)}-01`;
    const prev = groups.get(key);
    if (!prev) {
      groups.set(key, { time: key, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume });
      continue;
    }
    prev.high = Math.max(prev.high, bar.high);
    prev.low = Math.min(prev.low, bar.low);
    prev.close = bar.close;
    prev.volume += bar.volume;
  }
  return [...groups.values()];
}

function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  const day = dt.getUTCDay();
  const delta = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function latestSessionBars<T extends { time: number }>(bars: readonly T[]): T[] {
  let latest: string | null = null;
  const keys = bars.map((bar) => regularSessionKey(bar.time));
  for (let i = keys.length - 1; i >= 0; i--) {
    if (keys[i]) {
      latest = keys[i]!;
      break;
    }
  }
  if (!latest) return [];
  return bars.filter((_, i) => keys[i] === latest);
}

export function isIntradayInterval(interval: ChartInterval): boolean {
  return interval === "5m" || interval === "15m" || interval === "60m";
}
