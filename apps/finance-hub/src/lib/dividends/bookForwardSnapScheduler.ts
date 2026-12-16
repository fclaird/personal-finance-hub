import type Database from "better-sqlite3";

import { getDb } from "@/lib/db";
import { logError, logLine } from "@/lib/log";
import { isoDateUtc } from "@/lib/dividends/dates";
import {
  bookForwardInputFingerprint,
  hasBookForwardSnapGaps,
  needsBookForwardSnapCapture,
  syncBookForwardSnaps,
} from "@/lib/dividends/bookForwardSnap";
import { isUsEquityRegularSessionOpen } from "@/lib/market/usEquitySession";

/** Empty books and thrown failures wait this long before another full pass. */
export const BOOK_FORWARD_EMPTY_BACKOFF_MS = 15 * 60 * 1000;

declare global {
  var __fhBookForwardSnapLastDate: string | undefined;
  var __fhBookForwardSnapFingerprint: string | undefined;
  var __fhBookForwardSnapEmptyUntil: number | undefined;
  var __fhBookForwardSnapRuns: number | undefined;
}

export function resetBookForwardSnapSchedulerForTests(): void {
  globalThis.__fhBookForwardSnapLastDate = undefined;
  globalThis.__fhBookForwardSnapFingerprint = undefined;
  globalThis.__fhBookForwardSnapEmptyUntil = undefined;
  globalThis.__fhBookForwardSnapRuns = 0;
}

export function bookForwardSchedulerRunsForTests(): number {
  return globalThis.__fhBookForwardSnapRuns ?? 0;
}

export function shouldSkipBookForwardSnapTick(args: {
  needsToday: boolean;
  hasGaps: boolean;
  alreadyRanToday: boolean;
  fingerprint: string;
  rememberedFingerprint: string | undefined;
  nowMs: number;
  emptyUntilMs: number | undefined;
}): boolean {
  if (!args.needsToday && !args.hasGaps && args.alreadyRanToday) return true;
  if (
    args.rememberedFingerprint != null &&
    args.fingerprint === args.rememberedFingerprint &&
    args.emptyUntilMs != null &&
    args.nowMs < args.emptyUntilMs
  ) {
    return true;
  }
  return false;
}

/** Once per UTC calendar day (or when gaps exist), log dividend-book NAV for the live forward chart. */
export async function maybeSyncBookForwardSnapsOnSchedulerTick(
  now: Date = new Date(),
  db: Database.Database = getDb(),
): Promise<void> {
  const today = isoDateUtc(now);
  const needsToday = needsBookForwardSnapCapture(db, now);
  const hasGaps = hasBookForwardSnapGaps(db, now);
  const alreadyRanToday = globalThis.__fhBookForwardSnapLastDate === today;
  const fingerprint = bookForwardInputFingerprint(db);

  if (
    shouldSkipBookForwardSnapTick({
      needsToday,
      hasGaps,
      alreadyRanToday,
      fingerprint,
      rememberedFingerprint: globalThis.__fhBookForwardSnapFingerprint,
      nowMs: now.getTime(),
      emptyUntilMs: globalThis.__fhBookForwardSnapEmptyUntil,
    })
  ) {
    return;
  }

  try {
    const rth = isUsEquityRegularSessionOpen(now);
    const result = await syncBookForwardSnaps(db, now, {
      fetchLiveQuotes: rth,
      backfill: hasGaps || needsToday,
    });
    globalThis.__fhBookForwardSnapLastDate = today;
    globalThis.__fhBookForwardSnapFingerprint = fingerprint;
    globalThis.__fhBookForwardSnapRuns = (globalThis.__fhBookForwardSnapRuns ?? 0) + 1;
    globalThis.__fhBookForwardSnapEmptyUntil =
      !result.ok && result.backfilled === 0 ? now.getTime() + BOOK_FORWARD_EMPTY_BACKOFF_MS : undefined;
    logLine(
      `book_forward_snap_sync ok=${result.ok} asOf=${result.asOf} backfilled=${result.backfilled}`,
    );
  } catch (e) {
    globalThis.__fhBookForwardSnapFingerprint = fingerprint;
    globalThis.__fhBookForwardSnapEmptyUntil = now.getTime() + BOOK_FORWARD_EMPTY_BACKOFF_MS;
    logError("book_forward_snap_scheduler_failed", e);
  }
}
