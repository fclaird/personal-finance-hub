import { createHash } from "node:crypto";

import { stableDrawingBook } from "@/lib/phoneCharts/drawings";
import type { PhoneIchimoku, PhoneMaRibbon, PhonePatternAlert, PhonePerformance, PhonePush } from "@/lib/phoneCharts/protocol";

/**
 * At most one push per five minutes while the cash session is open.
 * 6.5h × 12 = 78 bundle writes if every window changes, plus about 6 off-hours
 * writes. With sync-on-open that stays under 150 KV writes a day, one `bundle` key.
 */
export const PHONE_PUSH_RTH_MS = 5 * 60 * 1000;

/** At most one push per three hours when the cash session is closed. */
export const PHONE_PUSH_OFF_MS = 3 * 60 * 60 * 1000;

export type PushClock = {
  lastAt: number;
  hash: string | null;
};

export function phoneContentHash(push: PhonePush): string {
  const bars: Record<string, Record<string, unknown>> = {};
  for (const [symbol, series] of Object.entries(push.candles)) {
    const next: Record<string, unknown> = {};
    for (const [interval, slot] of Object.entries(series ?? {})) {
      if (slot) next[interval] = slot.bars;
    }
    bars[symbol] = next;
  }
  const quotes: Record<string, unknown> = {};
  for (const symbol of Object.keys(push.snapshot.quotes ?? {}).sort()) {
    const quote = push.snapshot.quotes?.[symbol];
    if (!quote) continue;
    quotes[symbol] = [quote.mark, quote.last, quote.close, quote.change, quote.changePercent, quote.extendedPrice];
  }
  const payload: Record<string, unknown> = {
    book: push.snapshot.book,
    watchlist: push.snapshot.watchlist,
    quotes,
    bars,
    drawings: stableDrawingBook(push.drawings),
  };
  const ma = stableMa(push.ma);
  if (ma) payload.ma = ma;
  const ichimoku = stableIchimoku(push.ichimoku);
  if (ichimoku) payload.ichimoku = ichimoku;
  const performance = stablePerformance(push.performance);
  if (performance) payload.performance = performance;
  const alerts = stableAlerts(push.alerts);
  if (alerts) payload.alerts = alerts;
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function stableAlerts(alerts: PhonePatternAlert[] | undefined): PhonePatternAlert[] | null {
  if (!alerts || alerts.length === 0) return null;
  return alerts;
}

function stablePerformance(performance: PhonePerformance | undefined): PhonePerformance | null {
  if (!performance) return null;
  return performance;
}

function stableMa(ma: PhoneMaRibbon | undefined): PhoneMaRibbon | null {
  if (!ma || ma.lines.length === 0) return null;
  return {
    visible: ma.visible,
    lines: ma.lines.map((line) => ({
      period: line.period,
      type: line.type,
      basis: line.basis,
      color: line.color.toUpperCase(),
      width: line.width,
      visible: line.visible,
    })),
  };
}

function stableIchimoku(ichimoku: PhoneIchimoku | undefined): PhoneIchimoku | null {
  if (!ichimoku) return null;
  return {
    ...ichimoku,
    conversionColor: ichimoku.conversionColor.toUpperCase(),
    baseColor: ichimoku.baseColor.toUpperCase(),
    spanAColor: ichimoku.spanAColor.toUpperCase(),
    spanBColor: ichimoku.spanBColor.toUpperCase(),
    laggingColor: ichimoku.laggingColor.toUpperCase(),
  };
}

/**
 * Force (a phone sync request) always pushes.
 * Otherwise wait out the session window, then skip when the book, bars, and drawings have not changed.
 */
export function decidePhonePush(input: {
  now: number;
  rth: boolean;
  hash: string;
  clock: PushClock;
  force: boolean;
}): { push: boolean; reason: "force" | "changed" | "unchanged" | "throttled" } {
  if (input.force) return { push: true, reason: "force" };
  const windowMs = input.rth ? PHONE_PUSH_RTH_MS : PHONE_PUSH_OFF_MS;
  if (input.clock.lastAt > 0 && input.now - input.clock.lastAt < windowMs) {
    return { push: false, reason: "throttled" };
  }
  if (input.clock.hash != null && input.clock.hash === input.hash) return { push: false, reason: "unchanged" };
  return { push: true, reason: "changed" };
}
