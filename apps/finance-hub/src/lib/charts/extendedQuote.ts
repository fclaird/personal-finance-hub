import { equitySession } from "@/lib/charts/extendedHours";
import { nyParts } from "@/lib/charts/bars";
import { isNyseHolidayYmd } from "@/lib/market/usEquitySession";
import type { ChartTime } from "@/lib/charts/types";

const PREMARKET_START_MIN = 4 * 60;
const REGULAR_OPEN_MIN = 9 * 60 + 30;
const REGULAR_CLOSE_MIN = 16 * 60;

/** Regular session hides the list block. Premarket uses the sun. Everything else uses the moon. */
export type ListExtendedPhase = "regular" | "premarket" | "afterHours";

export type ExtendedMove = {
  dollars: number;
  percent: number;
};

/**
 * When the list should show an extended-hours block.
 * Weekends, NYSE holidays, overnight (before 4:00 and after 8:00 PM ET), and the
 * 4:00–8:00 PM session are `afterHours` so the most recent extended print can show.
 * Premarket is the weekday 4:00–9:30 AM window. Regular hours hide the block.
 */
export function listExtendedPhase(now: Date): ListExtendedPhase {
  const parts = nyParts(now.getTime() / 1000);
  const weekend = parts.weekday === "Sat" || parts.weekday === "Sun";
  const closedDay = weekend || isNyseHolidayYmd(parts.date);
  if (!closedDay && parts.minutes >= REGULAR_OPEN_MIN && parts.minutes < REGULAR_CLOSE_MIN) return "regular";
  if (!closedDay && parts.minutes >= PREMARKET_START_MIN && parts.minutes < REGULAR_OPEN_MIN) return "premarket";
  return "afterHours";
}

/** Extended last versus the regular-session close. Null when either price is missing. */
export function extendedSessionChange(extendedPrice: number | null, regularClose: number | null): ExtendedMove | null {
  if (extendedPrice == null || regularClose == null) return null;
  if (!Number.isFinite(extendedPrice) || !Number.isFinite(regularClose) || !(extendedPrice > 0) || !(regularClose > 0)) {
    return null;
  }
  const dollars = extendedPrice - regularClose;
  return { dollars, percent: (dollars / regularClose) * 100 };
}

function layer(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return null;
}

function positive(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

/**
 * Schwab `/quotes` entries carry an `extended` layer (`lastPrice`, `mark`) beside
 * `quote.closePrice` and `regular.regularMarketLastPrice`. That layer is the
 * extended-hours print. Yahoo-style postMarket fields are not on this payload.
 */
export function extendedPriceFromSchwabEntry(entry: unknown): number | null {
  const root = layer(entry);
  if (!root) return null;
  const extended = layer(root.extended);
  return positive(extended?.lastPrice) ?? positive(extended?.mark);
}

/**
 * Regular-session close used as the extended-hours baseline.
 * When today's daily bar exists, the previous bar is that close. Otherwise the last daily close is.
 */
export function regularCloseFromDaily(bars: readonly { time: ChartTime; close: number }[], today: string): number | null {
  const daily = bars.filter((bar) => typeof bar.time === "string" && bar.close > 0);
  const last = daily[daily.length - 1];
  if (!last) return null;
  if (last.time === today) {
    const prev = daily[daily.length - 2];
    return prev && prev.close > 0 ? prev.close : null;
  }
  return last.close;
}

/** Latest premarket or after-hours close in an ascending intraday series. */
export function latestExtendedClose(bars: readonly { time: ChartTime; close: number }[]): number | null {
  for (let i = bars.length - 1; i >= 0; i--) {
    const bar = bars[i]!;
    if (typeof bar.time !== "number" || !(bar.close > 0) || !Number.isFinite(bar.close)) continue;
    const session = equitySession(bar.time);
    if (session === "premarket" || session === "afterHours") return bar.close;
  }
  return null;
}
