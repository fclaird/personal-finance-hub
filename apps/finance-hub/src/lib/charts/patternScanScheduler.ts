import { getDb } from "@/lib/db";
import { yieldEventLoop } from "@/lib/eventLoopDiag";
import { logError, logLine } from "@/lib/log";
import { scanBookChartPatterns, listBookPatternSymbols, candlesForPatternInterval, scanChartPatterns } from "@/lib/charts/patternStateStore";
import type { PatternInterval } from "@/lib/charts/patterns";

declare global {
  var __fhPatternScanInFlight: boolean | undefined;
}

export function resetPatternScanSchedulerForTests(): void {
  globalThis.__fhPatternScanInFlight = false;
}

/** Non-blocking Book-only pattern pass. Watchlist names are never scanned here. */
export async function maybeScanBookChartPatternsOnSchedulerTick(): Promise<void> {
  if (globalThis.__fhPatternScanInFlight) return;
  globalThis.__fhPatternScanInFlight = true;
  try {
    const db = getDb();
    const symbols = listBookPatternSymbols(db, { flavor: "main", dataMode: "auto" });
    let scanned = 0;
    let cached = 0;
    for (const symbol of symbols) {
      for (const interval of ["1d", "1wk"] as PatternInterval[]) {
        const candles = candlesForPatternInterval(db, symbol, interval);
        if (candles.length === 0) continue;
        const result = scanChartPatterns(db, symbol, interval, candles);
        scanned += 1;
        if (result.cached) cached += 1;
        await yieldEventLoop();
      }
    }
    if (scanned > 0) logLine(`chart_pattern_scan symbols=${symbols.length} scanned=${scanned} cached=${cached}`);
  } catch (error) {
    logError("chart_pattern_scan_failed", error);
  } finally {
    globalThis.__fhPatternScanInFlight = false;
  }
}

export function scanBookChartPatternsNow(): ReturnType<typeof scanBookChartPatterns> {
  return scanBookChartPatterns(getDb(), { flavor: "main", dataMode: "auto" });
}
