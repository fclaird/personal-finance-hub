import { listExtendedPhase, extendedSessionChange, type ListExtendedPhase } from "@/lib/charts/extendedQuote";
import { dayChange, type DayChange } from "@/lib/charts/symbolList";
import type { ChartCandle } from "@/lib/charts/types";
import { isUsEquityRegularSessionOpen, nyYmd } from "@/lib/market/usEquitySession";

import type { PhoneInterval, PhoneQuote } from "@/lib/phoneCharts/protocol";

/** Amber the timestamp when the series is older than this during the cash session. */
export const PHONE_DATA_STALE_MS = 15 * 60 * 1000;

export type PhoneExtendedPrint = {
  phase: Exclude<ListExtendedPhase, "regular">;
  price: number;
  percent: number;
};

export type PhoneReadout = {
  /** Regular-session mark, or last when mark is missing. */
  price: number | null;
  change: DayChange;
  extended: PhoneExtendedPrint | null;
  stale: boolean;
};

function positive(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) && value > 0 ? value : null;
}

function mondayKey(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  const day = dt.getUTCDay();
  const delta = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function calendarBarIsCurrent(interval: PhoneInterval, barTime: string, nowMs: number): boolean {
  const today = nyYmd(new Date(nowMs));
  if (interval === "1d") return barTime === today;
  if (interval === "1wk") return barTime === mondayKey(today);
  if (interval === "1mo") return barTime.slice(0, 7) === today.slice(0, 7);
  return false;
}

/** Price written onto the last bar: extended print outside the cash session, otherwise the mark. */
export function candlePatchPrice(quote: PhoneQuote | null | undefined, now: Date): number | null {
  if (!quote) return null;
  if (listExtendedPhase(now) !== "regular") {
    const extended = positive(quote.extendedPrice);
    if (extended) return extended;
  }
  return positive(quote.mark) ?? positive(quote.last);
}

export function barAcceptsLivePrice(bar: ChartCandle, interval: PhoneInterval, nowMs: number): boolean {
  if (typeof bar.time === "number") {
    const ageSec = nowMs / 1000 - bar.time;
    const limit = interval === "60m" ? 75 * 60 : 20 * 60;
    return ageSec >= -120 && ageSec <= limit;
  }
  return calendarBarIsCurrent(interval, bar.time, nowMs);
}

/**
 * Move the last bar's close to the live print when that bar is the current one.
 * A series that stopped on an older session is left alone.
 */
export function patchLastCandle(
  bars: readonly ChartCandle[],
  price: number | null,
  interval: PhoneInterval,
  nowMs: number,
): ChartCandle[] {
  if (price == null || !(price > 0) || bars.length === 0) return bars.slice();
  const last = bars[bars.length - 1]!;
  if (!barAcceptsLivePrice(last, interval, nowMs)) return bars.slice();
  const next = bars.slice();
  next[next.length - 1] = {
    ...last,
    close: price,
    high: Math.max(last.high, price),
    low: Math.min(last.low, price),
  };
  return next;
}

export function seriesIsStale(asOf: string | null | undefined, nowMs: number, marketHours: boolean): boolean {
  if (!marketHours || !asOf) return false;
  const age = nowMs - Date.parse(asOf);
  return Number.isFinite(age) && age > PHONE_DATA_STALE_MS;
}

/**
 * Header and list price. The mark is the number on screen. Outside regular hours
 * the extended print is a second figure, same as the desktop list.
 * `stale` follows the candle series time, not the push clock.
 */
export function phoneReadout(input: {
  quote?: PhoneQuote | null;
  now: Date;
  seriesAsOf?: string | null;
  fallback?: { price: number | null; change: DayChange };
}): PhoneReadout {
  const mark = positive(input.quote?.mark) ?? positive(input.quote?.last) ?? positive(input.fallback?.price ?? null);
  const close = positive(input.quote?.close);
  const change = mark != null && close != null ? dayChange(mark, close) : (input.fallback?.change ?? { dollars: null, percent: null });
  const phase = listExtendedPhase(input.now);
  let extended: PhoneExtendedPrint | null = null;
  const extendedPrice = positive(input.quote?.extendedPrice);
  if (phase !== "regular" && extendedPrice && close) {
    const move = extendedSessionChange(extendedPrice, close);
    if (move) extended = { phase, price: extendedPrice, percent: move.percent };
  }
  return {
    price: mark,
    change,
    extended,
    stale: seriesIsStale(input.seriesAsOf, input.now.getTime(), isUsEquityRegularSessionOpen(input.now)),
  };
}
