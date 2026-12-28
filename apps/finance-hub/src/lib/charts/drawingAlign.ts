import { addDaysIso, isIntradayInterval, nyParts, sessionDate, zonedUtcSeconds } from "@/lib/charts/bars";
import { sessionBarsPerDay } from "@/lib/charts/futureDraw";
import type { DrawPoint } from "@/lib/charts/drawings";
import type { ChartInterval, ChartTime } from "@/lib/charts/types";

const OPEN_MIN = 9 * 60 + 30;
const CLOSE_MIN = 16 * 60;
const INDEX_EPS = 1e-4;

type BarLike = { time: ChartTime } | ChartTime;

type SeriesCache = {
  length: number;
  first: ChartTime | undefined;
  last: ChartTime | undefined;
  times: ChartTime[];
  calendarKeys: number[] | null;
  intradayKeys: number[] | null;
};

/** Parsed keys for one series array. Paint looks up thousands of times per frame. */
const seriesCache = new WeakMap<object, SeriesCache>();

/**
 * Logical index of a drawing anchor on the active candle series.
 * Calendar bars are `YYYY-MM-DD` (weeks start Monday, months start on the 1st).
 * Intraday bars are unix seconds. Either anchor form maps onto the series:
 * an exact bar, a fraction between two bars, or an extrapolated index when the
 * anchor is before the first loaded bar or out in future whitespace.
 * Saved times are not rewritten here.
 */
export function drawingLogicalIndex(
  time: ChartTime,
  bars: readonly BarLike[],
  interval: ChartInterval,
): number | null {
  const series = seriesOf(bars);
  if (series == null || series.times.length === 0) return null;
  if (isIntradayInterval(interval)) return intradayIndex(time, series, interval);
  return calendarIndex(time, series, interval);
}

/** @see drawingLogicalIndex. Interval is inferred when a caller does not know it. */
export function drawingBarIndex(
  time: ChartTime,
  bars: readonly BarLike[],
  interval?: ChartInterval,
): number | null {
  const series = seriesOf(bars);
  if (series == null || series.times.length === 0) return null;
  return drawingLogicalIndex(time, bars, interval ?? inferInterval(series.times));
}

/**
 * Screen x for a logical index. Far anchors (before the first bar, or past the
 * loaded whitespace) still get a finite x from the bar spacing, so a line that
 * crosses the pane is drawn instead of dropped.
 *
 * lightweight-charts 5.3.0 `logicalToCoordinate` returns `0` (the left edge)
 * for any non-integer index instead of `null`. Fractional anchors — a daily
 * date viewed on weekly or monthly bars — must interpolate between the
 * neighboring whole bars. Passing the fraction through pins that endpoint at
 * x = 0 while the exact-bar endpoint still tracks scale roll and zoom.
 */
export function coordinateFromLogical(
  index: number,
  logicalToCoordinate: (logical: number) => number | null,
): number | null {
  if (!Number.isFinite(index)) return null;
  if (!Number.isInteger(index)) {
    const lo = Math.floor(index);
    const hi = lo + 1;
    const xLo = readCoordinate(logicalToCoordinate, lo);
    const xHi = readCoordinate(logicalToCoordinate, hi);
    if (xLo != null && xHi != null) return xLo + (xHi - xLo) * (index - lo);
    return extrapolateFromBarSpacing(index, logicalToCoordinate);
  }
  const direct = readCoordinate(logicalToCoordinate, index);
  if (direct != null) return direct;
  return extrapolateFromBarSpacing(index, logicalToCoordinate);
}

function extrapolateFromBarSpacing(
  index: number,
  logicalToCoordinate: (logical: number) => number | null,
): number | null {
  const x0 = readCoordinate(logicalToCoordinate, 0);
  const x1 = readCoordinate(logicalToCoordinate, 1);
  if (x0 == null || x1 == null) return null;
  return x0 + (x1 - x0) * index;
}

/** Inverse of {@link drawingLogicalIndex}, snapped to an integer unix time or a session date. */
export function timeFromLogicalIndex(
  times: readonly ChartTime[],
  logical: number,
  interval: ChartInterval,
): ChartTime | null {
  if (!Number.isFinite(logical) || times.length === 0) return null;
  const last = times.length - 1;
  if (logical >= -INDEX_EPS && logical <= last + INDEX_EPS) {
    const nearest = Math.round(logical);
    if (Math.abs(logical - nearest) < INDEX_EPS && nearest >= 0 && nearest <= last) return times[nearest]!;
    const i = Math.max(0, Math.min(last - 1, Math.floor(logical)));
    const frac = Math.min(1, Math.max(0, logical - i));
    const a = times[i]!;
    const b = times[i + 1]!;
    if (typeof a === "number" && typeof b === "number") return Math.round(a + (b - a) * frac);
    if (typeof a === "string" && typeof b === "string") return dateAlong(a, b, frac);
  }
  const edgeIndex = logical < 0 ? 0 : last;
  const edge = times[edgeIndex]!;
  const delta = logical - edgeIndex;
  if (isIntradayInterval(interval)) {
    if (typeof edge !== "number" || !Number.isFinite(edge)) return null;
    const epoch = epochFromRthPosition(rthPosition(edge, interval) + delta, interval);
    return Number.isFinite(epoch) ? Math.round(epoch) : null;
  }
  if (typeof edge !== "string") return null;
  if (interval === "1wk") return addDaysIso(edge, Math.round(delta * 7));
  if (interval === "1mo") return isoFromMonthPosition(monthPosition(edge) + delta);
  const ordinal = weekdayIndex(edge);
  if (ordinal == null) return null;
  return isoFromWeekdayOrdinal(ordinal + Math.round(delta));
}

/**
 * Move one anchor by whole bars of the active interval.
 * A zero bar shift keeps the saved time exactly, including its string or number form.
 * An anchor that cannot be projected keeps its saved time and only takes the price edit.
 */
export function shiftDrawingAnchor(
  source: DrawPoint,
  times: readonly ChartTime[],
  interval: ChartInterval,
  barShift: number,
  dPrice: number,
): DrawPoint {
  const price = source.price + dPrice;
  const steps = Math.trunc(barShift);
  if (!Number.isFinite(steps) || steps === 0) return { time: source.time, price };
  const index = drawingLogicalIndex(source.time, times, interval);
  if (index == null) return { time: source.time, price };
  const time = timeFromLogicalIndex(times, index + steps, interval);
  return { time: time ?? source.time, price };
}

function readCoordinate(logicalToCoordinate: (logical: number) => number | null, index: number): number | null {
  try {
    const value = logicalToCoordinate(index);
    return value != null && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function barTime(bar: BarLike | undefined): ChartTime | undefined {
  if (bar == null) return undefined;
  if (typeof bar === "string" || typeof bar === "number") return bar;
  if (typeof bar.time === "string" || typeof bar.time === "number") return bar.time;
  return undefined;
}

function readTimes(bars: readonly BarLike[]): ChartTime[] | null {
  const out: ChartTime[] = [];
  for (const bar of bars) {
    const time = barTime(bar);
    if (time == null) return null;
    out.push(time);
  }
  return out;
}

function seriesOf(bars: readonly BarLike[]): SeriesCache | null {
  const length = bars.length;
  const first = barTime(bars[0]);
  const last = barTime(bars[length - 1]);
  const cached = seriesCache.get(bars);
  if (cached && cached.length === length && cached.first === first && cached.last === last) return cached;
  const times = readTimes(bars);
  if (times == null) return null;
  const calendarKeys = calendarKeysOf(times);
  const intradayKeys = intradayKeysOf(times);
  const next: SeriesCache = { length, first, last, times, calendarKeys, intradayKeys };
  seriesCache.set(bars, next);
  return next;
}

function calendarKeysOf(times: readonly ChartTime[]): number[] | null {
  const keys: number[] = [];
  for (const time of times) {
    if (typeof time !== "string") return null;
    const key = dayNumber(time);
    if (key == null || !Number.isFinite(key)) return null;
    keys.push(key);
  }
  return keys;
}

function intradayKeysOf(times: readonly ChartTime[]): number[] | null {
  const keys: number[] = [];
  for (const time of times) {
    const key = epochSeconds(time);
    if (key == null || !Number.isFinite(key)) return null;
    keys.push(key);
  }
  return keys;
}

function inferInterval(times: readonly ChartTime[]): ChartInterval {
  const first = times[0];
  const second = times[1];
  if (typeof first === "number") {
    if (typeof second !== "number") return "5m";
    const step = second - first;
    if (step >= 45 * 60) return "60m";
    if (step >= 10 * 60) return "15m";
    return "5m";
  }
  if (typeof first === "string" && typeof second === "string") {
    const span = (dayNumber(second) ?? 0) - (dayNumber(first) ?? 0);
    if (span >= 20) return "1mo";
    if (span >= 5) return "1wk";
  }
  return "1d";
}

function intradayIndex(time: ChartTime, series: SeriesCache, interval: ChartInterval): number | null {
  const target = epochSeconds(time);
  const keys = series.intradayKeys;
  if (target == null || keys == null) return null;
  const last = keys.length - 1;
  if (keys.length === 1) {
    if (target === keys[0]) return 0;
    return rthPosition(target, interval) - rthPosition(keys[0]!, interval);
  }
  if (target < keys[0]!) return rthPosition(target, interval) - rthPosition(keys[0]!, interval);
  if (target > keys[last]!) return last + (rthPosition(target, interval) - rthPosition(keys[last]!, interval));
  return interpolate(target, keys);
}

function calendarIndex(time: ChartTime, series: SeriesCache, interval: ChartInterval): number | null {
  const day = calendarDay(time);
  if (day == null) return null;
  const target = dayNumber(day);
  const keys = series.calendarKeys;
  if (target == null || keys == null) return null;
  const last = keys.length - 1;
  if (keys.length === 1) {
    if (target === keys[0]) return 0;
    return calendarDelta(String(series.times[0]), day, interval);
  }
  if (target < keys[0]!) return calendarDelta(String(series.times[0]), day, interval);
  if (target > keys[last]!) return last + calendarDelta(String(series.times[last]), day, interval);
  return interpolate(target, keys);
}

function calendarDelta(fromIso: string, toIso: string, interval: ChartInterval): number {
  if (interval === "1wk") {
    const from = dayNumber(fromIso);
    const to = dayNumber(toIso);
    if (from == null || to == null) return 0;
    return (to - from) / 7;
  }
  if (interval === "1mo") return monthPosition(toIso) - monthPosition(fromIso);
  const from = weekdayIndex(fromIso);
  const to = weekdayIndex(toIso);
  if (from == null || to == null) return 0;
  return to - from;
}

function stepMinutes(interval: ChartInterval): number {
  if (interval === "15m") return 15;
  if (interval === "60m") return 60;
  return 5;
}

/** Regular-session bar position. Weekends and the close roll onto the next weekday open. */
function rthPosition(ts: number, interval: ChartInterval): number {
  const step = stepMinutes(interval);
  const perDay = sessionBarsPerDay(interval);
  const p = nyParts(ts);
  const weekend = p.weekday === "Sat" || p.weekday === "Sun";
  let year = p.year;
  let month = p.month;
  let day = p.day;
  let offsetMin = p.minutes - OPEN_MIN;
  if (weekend || p.minutes >= CLOSE_MIN) {
    const next = nextWeekday(year, month, day);
    year = next.year;
    month = next.month;
    day = next.day;
    offsetMin = 0;
  }
  const ordinal = weekdayOrdinal(year, month, day);
  return ordinal * perDay + offsetMin / step;
}

function epochFromRthPosition(pos: number, interval: ChartInterval): number {
  const step = stepMinutes(interval);
  const perDay = sessionBarsPerDay(interval);
  let ordinal = Math.floor(pos / perDay);
  let offset = pos - ordinal * perDay;
  if (offset < 0) {
    ordinal -= 1;
    offset += perDay;
  }
  const iso = isoFromWeekdayOrdinal(ordinal);
  const parts = iso.split("-").map(Number);
  const open = zonedUtcSeconds(parts[0]!, parts[1]!, parts[2]!, 9, 30);
  return open + offset * step * 60;
}

function nextWeekday(year: number, month: number, day: number): { year: number; month: number; day: number } {
  let cursor = isoFromParts(year, month, day);
  for (let i = 0; i < 6; i++) {
    cursor = addDaysIso(cursor, 1);
    const wd = utcWeekday(cursor);
    if (wd !== 0 && wd !== 6) {
      const [y, m, d] = cursor.split("-").map(Number);
      return { year: y!, month: m!, day: d! };
    }
  }
  const [y, m, d] = cursor.split("-").map(Number);
  return { year: y!, month: m!, day: d! };
}

function epochSeconds(time: ChartTime): number | null {
  if (typeof time === "number" && Number.isFinite(time)) return time > 1e12 ? Math.round(time / 1000) : time;
  if (typeof time === "string" && /^\d{4}-\d{2}-\d{2}$/.test(time)) {
    const [y, m, d] = time.split("-").map(Number);
    return zonedUtcSeconds(y!, m!, d!, 9, 30);
  }
  return null;
}

function calendarDay(time: ChartTime): string | null {
  if (typeof time === "string" && /^\d{4}-\d{2}-\d{2}$/.test(time)) return time;
  if (typeof time === "number" && Number.isFinite(time)) return sessionDate(time > 1e12 ? time / 1000 : time);
  return null;
}

function dayNumber(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000;
}

function utcWeekday(iso: string): number {
  const n = dayNumber(iso);
  if (n == null) return 0;
  return new Date(n * 86_400_000).getUTCDay();
}

/** Weekday ordinal of a civil date. 1970-01-01 (Thursday) is 0. Weekends share the next Monday's slot. */
function weekdayIndex(iso: string): number | null {
  const n = dayNumber(iso);
  if (n == null) return null;
  return weekdayOrdinalFromDay(n);
}

function weekdayOrdinal(year: number, month: number, day: number): number {
  return weekdayOrdinalFromDay(Date.UTC(year, month - 1, day) / 86_400_000);
}

function weekdayOrdinalFromDay(days: number): number {
  if (days >= 0) {
    const full = Math.floor(days / 7) * 5;
    let extra = 0;
    const rem = days % 7;
    for (let i = 0; i < rem; i++) {
      const wd = (4 + i) % 7;
      if (wd !== 0 && wd !== 6) extra += 1;
    }
    return full + extra;
  }
  const n = -days;
  const full = Math.floor(n / 7) * 5;
  let extra = 0;
  const rem = n % 7;
  for (let i = 1; i <= rem; i++) {
    const wd = (4 - (i % 7) + 7) % 7;
    if (wd !== 0 && wd !== 6) extra += 1;
  }
  return -(full + extra);
}

function isoFromWeekdayOrdinal(ordinal: number): string {
  const weeks = Math.floor(ordinal / 5);
  const rem = ((ordinal % 5) + 5) % 5;
  const offsets = [0, 1, 4, 5, 6];
  const days = weeks * 7 + offsets[rem]!;
  return new Date(days * 86_400_000).toISOString().slice(0, 10);
}

function monthPosition(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const dim = daysInMonth(y!, m!);
  return y! * 12 + (m! - 1) + ((d ?? 1) - 1) / dim;
}

function isoFromMonthPosition(pos: number): string {
  let monthIndex = Math.floor(pos);
  let frac = pos - monthIndex;
  if (frac < 0) {
    monthIndex -= 1;
    frac += 1;
  }
  const year = Math.floor(monthIndex / 12);
  const month = monthIndex - year * 12 + 1;
  const dim = daysInMonth(year, month);
  const day = Math.min(dim, Math.max(1, 1 + Math.round(frac * dim - 1e-9)));
  return isoFromParts(year, month, day);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isoFromParts(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function dateAlong(a: string, b: string, frac: number): string {
  const da = dayNumber(a);
  const db = dayNumber(b);
  if (da == null || db == null) return a;
  const days = Math.round(da + (db - da) * frac);
  return new Date(days * 86_400_000).toISOString().slice(0, 10);
}

function interpolate(target: number, keys: readonly number[]): number | null {
  if (keys.length === 0) return null;
  if (keys.length === 1) return target === keys[0] ? 0 : null;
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
