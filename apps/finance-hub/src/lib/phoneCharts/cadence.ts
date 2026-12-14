import { createHash } from "node:crypto";

import { stableDrawingBook } from "@/lib/phoneCharts/drawings";
import type { PhoneMaRibbon, PhonePush } from "@/lib/phoneCharts/protocol";

/** At most one push per half hour while the cash session is open. */
export const PHONE_PUSH_RTH_MS = 30 * 60 * 1000;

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
  const payload: Record<string, unknown> = {
    book: push.snapshot.book,
    watchlist: push.snapshot.watchlist,
    bars,
    drawings: stableDrawingBook(push.drawings),
  };
  const ma = stableMa(push.ma);
  if (ma) payload.ma = ma;
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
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
