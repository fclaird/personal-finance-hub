import { isIntradayInterval } from "@/lib/charts/bars";
import { extendedSessionChange, type ListExtendedPhase } from "@/lib/charts/extendedQuote";
import { CANDLE_DOWN, CANDLE_UP } from "@/lib/charts/palette";
import type { ChartInterval } from "@/lib/charts/types";

export type ExtendedHoursLine = {
  price: number;
  phase: "premarket" | "afterHours";
  percent: number;
  color: string;
  title: string;
};

/** Prices that print as the same cent are the regular close, so the line stays off. */
function samePrint(extendedPrice: number, regularClose: number): boolean {
  return Math.abs(extendedPrice - regularClose) < 0.0005;
}

export function formatExtendedPercent(percent: number): string {
  const sign = percent > 0 ? "+" : "";
  return `${sign}${percent.toFixed(1)}%`;
}

/**
 * Quoted close wins. On a daily chart the last candle is that regular-session close
 * when the quote has not arrived. Weekly and monthly bars are not today's close.
 */
export function regularCloseForChart(
  interval: ChartInterval,
  quotedClose: number | null,
  dailyCandleClose: number | null,
): number | null {
  if (quotedClose != null && Number.isFinite(quotedClose) && quotedClose > 0) return quotedClose;
  if (interval === "1d" && dailyCandleClose != null && Number.isFinite(dailyCandleClose) && dailyCandleClose > 0) {
    return dailyCandleClose;
  }
  return null;
}

/**
 * Horizontal extended print while the cash session is shut.
 * Premarket uses the sun. After-hours, overnight, weekends, and holidays use the moon.
 * Daily, weekly, and monthly charts draw it whenever a valid print exists.
 * Intraday charts draw it only when Ext is off, because Ext already plots those candles.
 * No line during regular hours, without a print, or when it matches the close.
 */
export function extendedHoursLine(input: {
  interval: ChartInterval;
  phase: ListExtendedPhase;
  extendedPrice: number | null;
  regularClose: number | null;
  /** Intraday Ext toggle. Omitted or true keeps the line off on 5m / 15m / 60m. */
  extendedHours?: boolean;
}): ExtendedHoursLine | null {
  if (input.phase === "regular") return null;
  if (isIntradayInterval(input.interval) && input.extendedHours !== false) return null;
  const price = input.extendedPrice;
  const close = input.regularClose;
  if (price == null || close == null || samePrint(price, close)) return null;
  const move = extendedSessionChange(price, close);
  if (!move || move.dollars === 0) return null;
  const tag = input.phase === "premarket" ? "☀ PM" : "☾ AH";
  return {
    price,
    phase: input.phase,
    percent: move.percent,
    color: price > close ? CANDLE_UP : CANDLE_DOWN,
    title: `${tag} ${price.toFixed(2)} ${formatExtendedPercent(move.percent)}`,
  };
}
