import { scheduleColdStartupDataPullOnce } from "@/lib/coldStartupDataPull";
import { readWalFileBytes } from "@/lib/dbPragmas";
import { getDbPath } from "@/lib/paths";
import {
  bridgeLog,
  checkpointWalOffThread,
  runTracked,
  startEventLoopMonitor,
  yieldEventLoop,
} from "@/lib/eventLoopDiag";
import { logError, logLine } from "@/lib/log";
import { isUsEquityRegularSessionOpen } from "@/lib/market/usEquitySession";
import { runSchwabRefreshSchedulerTick } from "@/lib/schwab/refreshOrchestrator";
import { maybeSyncBookForwardSnapsOnSchedulerTick } from "@/lib/dividends/bookForwardSnapScheduler";
import { maybeSyncRealEstateMonthly } from "@/lib/realEstate/monthly";
import { abortGlanceWarm, glanceWarmIsRunning, warmGlanceCache } from "@/lib/terminal/glanceCache";
import { runPhoneChartsTick } from "@/lib/phoneCharts/tick";
import { maybeScanBookChartPatternsOnSchedulerTick } from "@/lib/charts/patternScanScheduler";

type SchedulerState = {
  started: boolean;
  metaIntervalId: NodeJS.Timeout | null;
  lastSlowRunAt: number;
  lastAccountValueRunAt: number;
  lastTickAt: number;
  lastCheckpointAt: number;
  inFlight: boolean;
  inFlightSince: number | null;
  overlapSkips: number;
  ticksStarted: number;
  stopGuard: (() => void) | null;
};

declare global {
  var __fhScheduler: SchedulerState | undefined;
}

const META_MS = 60_000;
const SLOW_MS = 600_000;
/** RTH account_value_points sync between full slow bundles (portfolio glance). */
const ACCOUNT_VALUE_RTH_MS = 180_000;
/**
 * Fold the WAL once a minute, on the worker. A 10-minute gap let it reach the
 * 32 MiB journal cap; copying that much held the database lock long enough to
 * stall the request thread. Byte threshold catches a burst between ticks.
 */
export const WAL_CHECKPOINT_INTERVAL_MS = 60_000;
export const WAL_CHECKPOINT_BYTES = 1024 * 1024;
/**
 * A tick that is still awaited after this is abandoned. The overlap flag is
 * cleared so the next minute can run. Health reports degraded a minute earlier.
 */
export const SCHEDULER_TICK_TIMEOUT_MS = 4 * 60_000;

export function shouldCheckpointWal(
  now: number,
  lastAt: number,
  intervalMs = WAL_CHECKPOINT_INTERVAL_MS,
  walBytes: number | null = null,
): boolean {
  if (walBytes != null && walBytes >= WAL_CHECKPOINT_BYTES) return true;
  return now - lastAt >= intervalMs;
}

export type SchedulerTimers = {
  setTimeout: (fn: () => void, ms: number) => NodeJS.Timeout;
  clearTimeout: (id: NodeJS.Timeout) => void;
  setInterval: (fn: () => void, ms: number) => NodeJS.Timeout;
  clearInterval: (id: NodeJS.Timeout) => void;
};

const defaultTimers: SchedulerTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
};

function state(): SchedulerState {
  if (!globalThis.__fhScheduler) {
    globalThis.__fhScheduler = {
      started: false,
      metaIntervalId: null,
      lastSlowRunAt: 0,
      lastAccountValueRunAt: 0,
      lastTickAt: 0,
      lastCheckpointAt: 0,
      inFlight: false,
      inFlightSince: null,
      overlapSkips: 0,
      ticksStarted: 0,
      stopGuard: null,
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

export type SchedulerStartOptions = {
  /** Test seam. Production omits this and runs the Schwab / glance tick. */
  tick?: () => Promise<void>;
  timers?: SchedulerTimers;
  intervalMs?: number;
  initialDelayMs?: number;
  /** Test seam. Production uses SCHEDULER_TICK_TIMEOUT_MS. */
  jobTimeoutMs?: number;
};

/**
 * One timer callback at a time.
 * A tick that outlives the interval used to start another Schwab/Yahoo/curl
 * fan-out every minute. Those calls had no deadline, so the leftovers held
 * sockets and child processes until the dev server stopped accepting connections.
 */
export function createHubScheduler(
  run: () => Promise<void>,
  opts: {
    intervalMs: number;
    initialDelayMs: number;
    timers?: SchedulerTimers;
    jobTimeoutMs?: number;
    stats: { inFlight: boolean; inFlightSince: number | null; overlapSkips: number; ticksStarted: number };
  },
): { stop: () => void } {
  const timers = opts.timers ?? defaultTimers;
  const stats = opts.stats;
  const jobTimeoutMs = opts.jobTimeoutMs ?? SCHEDULER_TICK_TIMEOUT_MS;
  let stopped = false;
  let generation = 0;
  let initialId: NodeJS.Timeout | null = null;
  let intervalId: NodeJS.Timeout | null = null;
  let jobTimeoutId: NodeJS.Timeout | null = null;

  const release = (gen: number) => {
    if (generation !== gen) return;
    stats.inFlight = false;
    stats.inFlightSince = null;
  };

  const fire = () => {
    if (stopped) return;
    if (stats.inFlight) {
      stats.overlapSkips += 1;
      if (stats.overlapSkips === 1) logLine("scheduler_tick_skipped_overlap");
      return;
    }
    const gen = ++generation;
    stats.inFlight = true;
    stats.inFlightSince = Date.now();
    stats.ticksStarted += 1;
    const timeoutId = timers.setTimeout(() => {
      if (generation !== gen) return;
      generation += 1;
      stats.inFlight = false;
      stats.inFlightSince = null;
      const line = `job_timeout name=scheduler_tick ms=${jobTimeoutMs}`;
      logLine(line);
      bridgeLog(line);
    }, jobTimeoutMs);
    jobTimeoutId = timeoutId;
    void run()
      .catch((e) => logError("scheduler_tick_failed", e))
      .finally(() => {
        timers.clearTimeout(timeoutId);
        if (jobTimeoutId === timeoutId) jobTimeoutId = null;
        release(gen);
      });
  };

  initialId = timers.setTimeout(fire, opts.initialDelayMs);
  intervalId = timers.setInterval(fire, opts.intervalMs);

  return {
    stop() {
      stopped = true;
      if (initialId != null) timers.clearTimeout(initialId);
      if (intervalId != null) timers.clearInterval(intervalId);
      if (jobTimeoutId != null) timers.clearTimeout(jobTimeoutId);
      initialId = null;
      intervalId = null;
      jobTimeoutId = null;
    },
  };
}

async function productionTick(s: SchedulerState): Promise<void> {
  await yieldEventLoop();
  // 0: this wrapper waits for the steps. Each step has its own deadline, and
  // createHubScheduler abandons the whole tick if it is still here at the cap.
  await runTracked("scheduler_tick", async () => {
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
    // Await these so a slow dividend snap cannot run beside the next tick.
    await runTracked("book_forward", () => maybeSyncBookForwardSnapsOnSchedulerTick()).catch((e) =>
      logError("scheduler_book_forward_snap_failed", e),
    );
    await runTracked("real_estate", () => maybeSyncRealEstateMonthly()).catch((e) =>
      logError("scheduler_real_estate_failed", e),
    );
    void runPhoneChartsTick().catch((e) => logError("scheduler_phone_sync_failed", e));
    void maybeScanBookChartPatternsOnSchedulerTick().catch((e) => logError("scheduler_chart_pattern_scan_failed", e));
    const now = Date.now();
    const walBytes = readWalFileBytes(getDbPath());
    if (shouldCheckpointWal(now, s.lastCheckpointAt ?? 0, WAL_CHECKPOINT_INTERVAL_MS, walBytes)) {
      try {
        const checkpoint = await runTracked("wal_checkpoint", () => checkpointWalOffThread(getDbPath()));
        s.lastCheckpointAt = now;
        logLine(
          `wal_checkpoint busy=${checkpoint.busy} log=${checkpoint.log} checkpointed=${checkpoint.checkpointed}`,
        );
      } catch (e) {
        logError("scheduler_wal_checkpoint_failed", e);
      }
    }
  }, 0);
  // Outside the overlap lock so a long market fetch does not skip the next
  // Schwab tick. warmGlanceCache waits out an in-flight tick before it reads
  // SQLite: both jobs share one synchronous connection, and a long .all() in
  // either one freezes HTTP until it returns.
  if (!glanceWarmIsRunning()) {
    void runTracked("glance_warm", () => warmGlanceCache()).catch((e) => {
      abortGlanceWarm();
      logError("scheduler_glance_warm_failed", e);
    });
  }
}

export function startSchedulerOnce(opts?: SchedulerStartOptions): { stop: () => void } {
  const s = state();
  if (s.started) return { stop: () => s.stopGuard?.() };

  const phase = process.env.NEXT_PHASE ?? "";
  if (phase.toLowerCase().includes("build")) return { stop: () => {} };

  s.started = true;
  startEventLoopMonitor();
  logLine("scheduler_start");
  if (!opts?.tick) scheduleColdStartupDataPullOnce();

  const jitterMs = () => Math.floor(Math.random() * 5_000);
  const guard = createHubScheduler(opts?.tick ?? (() => productionTick(s)), {
    intervalMs: opts?.intervalMs ?? META_MS,
    initialDelayMs: opts?.initialDelayMs ?? 10_000 + jitterMs(),
    timers: opts?.timers,
    jobTimeoutMs: opts?.jobTimeoutMs,
    stats: s,
  });
  s.stopGuard = guard.stop;
  return guard;
}

export function resetSchedulerForTests(): void {
  const s = globalThis.__fhScheduler;
  s?.stopGuard?.();
  globalThis.__fhScheduler = undefined;
}

export function schedulerDebugState() {
  const s = state();
  return {
    started: s.started,
    inFlight: s.inFlight,
    inFlightSince: s.inFlightSince,
    inFlightAgeMs: s.inFlight && s.inFlightSince != null ? Date.now() - s.inFlightSince : 0,
    overlapSkips: s.overlapSkips,
    ticksStarted: s.ticksStarted,
    lastSlowRunAt: s.lastSlowRunAt,
    lastAccountValueRunAt: s.lastAccountValueRunAt,
    lastTickAt: s.lastTickAt,
    rthOpen: isUsEquityRegularSessionOpen(new Date()),
  };
}
