import { scheduleColdStartupDataPullOnce } from "@/lib/coldStartupDataPull";
import { logError, logLine } from "@/lib/log";
import { isUsEquityRegularSessionOpen } from "@/lib/market/usEquitySession";
import { runSchwabRefreshSchedulerTick } from "@/lib/schwab/refreshOrchestrator";
import { maybeSyncBookForwardSnapsOnSchedulerTick } from "@/lib/dividends/bookForwardSnapScheduler";
import { maybeSyncRealEstateMonthly } from "@/lib/realEstate/monthly";
import { warmGlanceCache } from "@/lib/terminal/glanceCache";
import { runPhoneChartsTick } from "@/lib/phoneCharts/tick";

type SchedulerState = {
  started: boolean;
  metaIntervalId: NodeJS.Timeout | null;
  lastSlowRunAt: number;
  lastAccountValueRunAt: number;
  lastTickAt: number;
  inFlight: boolean;
  overlapSkips: number;
};

declare global {
  var __fhScheduler: SchedulerState | undefined;
}

const META_MS = 60_000;
const SLOW_MS = 600_000;
/** RTH account_value_points sync between full slow bundles (portfolio glance). */
const ACCOUNT_VALUE_RTH_MS = 180_000;

function state(): SchedulerState {
  if (!globalThis.__fhScheduler) {
    globalThis.__fhScheduler = {
      started: false,
      metaIntervalId: null,
      lastSlowRunAt: 0,
      lastAccountValueRunAt: 0,
      lastTickAt: 0,
      inFlight: false,
      overlapSkips: 0,
    };
  }
  return globalThis.__fhScheduler;
}

export function seedSchedulerAfterColdPull(): void {
  const s = state();
  const now = Date.now();
  s.lastSlowRunAt = now;
  s.lastAccountValueRunAt = now;
}

export function startSchedulerOnce() {
  const s = state();
  if (s.started) return;

  const phase = process.env.NEXT_PHASE ?? "";
  if (phase.toLowerCase().includes("build")) return;

  s.started = true;
  logLine("scheduler_start");
  scheduleColdStartupDataPullOnce();

  async function tick() {
    await runSchedulerTickExclusive(
      s,
      async () => {
        try {
          s.lastTickAt = Date.now();
          const { lastSlowRunAt, lastAccountValueRunAt } = await runSchwabRefreshSchedulerTick({
            lastSlowRunAt: s.lastSlowRunAt,
            lastAccountValueRunAt: s.lastAccountValueRunAt,
            slowIntervalMs: SLOW_MS,
            accountValueIntervalMs: ACCOUNT_VALUE_RTH_MS,
          });
          s.lastSlowRunAt = lastSlowRunAt;
          s.lastAccountValueRunAt = lastAccountValueRunAt;
        } catch (e) {
          logError("scheduler_schwab_refresh_tick_failed", e);
        }
        await Promise.all([
          maybeSyncBookForwardSnapsOnSchedulerTick().catch((e) => logError("scheduler_book_forward_snap_failed", e)),
          maybeSyncRealEstateMonthly().catch((e) => logError("scheduler_real_estate_failed", e)),
          runPhoneChartsTick().catch((e) => logError("scheduler_phone_sync_failed", e)),
        ]);
      },
      () => {
        // Glance stays outside the overlap lock. A slow warm must not skip the next tick's other jobs.
        void warmGlanceCache().catch((e) => logError("scheduler_glance_warm_failed", e));
      },
    );
  }

  const jitterMs = () => Math.floor(Math.random() * 5_000);
  setTimeout(() => void tick(), 10_000 + jitterMs());
  s.metaIntervalId = setInterval(() => void tick(), META_MS);
}

/**
 * One tick at a time for the jobs inside `work`.
 * `afterLock` runs only after the flag drops, so a long glance warm cannot
 * make the next minute skip book, real-estate, phone, or Schwab refresh.
 */
export function runSchedulerTickExclusive(
  stats: { inFlight: boolean; overlapSkips: number },
  work: () => Promise<void>,
  afterLock?: () => void,
): Promise<void> {
  if (stats.inFlight) {
    stats.overlapSkips += 1;
    logLine("scheduler_tick_skipped_overlap");
    return Promise.resolve();
  }
  stats.inFlight = true;
  return work()
    .catch((e) => logError("scheduler_tick_failed", e))
    .finally(() => {
      stats.inFlight = false;
      afterLock?.();
    });
}

export function schedulerDebugState() {
  const s = state();
  return {
    started: s.started,
    inFlight: s.inFlight,
    overlapSkips: s.overlapSkips,
    lastSlowRunAt: s.lastSlowRunAt,
    lastAccountValueRunAt: s.lastAccountValueRunAt,
    lastTickAt: s.lastTickAt,
    rthOpen: isUsEquityRegularSessionOpen(new Date()),
  };
}
