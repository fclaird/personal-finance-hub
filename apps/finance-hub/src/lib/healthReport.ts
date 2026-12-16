/**
 * A tick still in flight, or a tracked job still recorded, after this is
 * degraded. The HTTP status stays 200 and `ok` stays true: start.mjs and the
 * launchd watchdog treat anything else as a dead server and kill it.
 */
export const SCHEDULER_STUCK_AFTER_MS = 3 * 60_000;

export type HealthSchedulerSnapshot = {
  started: boolean;
  inFlight: boolean;
  overlapSkips: number;
  ticksStarted: number;
  lastTickAt: number;
  lastSlowRunAt: number;
  lastAccountValueRunAt: number;
  /** How long the overlap flag has been held. Zero when the tick is idle. */
  inFlightAgeMs?: number;
  /** Oldest runTracked job. Stays above the stuck line when a tick was abandoned but never settled. */
  oldestJobAgeMs?: number;
};

export type HealthReport = {
  ok: true;
  /** True when a scheduler job has been in flight longer than SCHEDULER_STUCK_AFTER_MS. */
  degraded: boolean;
  pid: number;
  uptimeSec: number;
  memory: {
    rss: number;
    heapUsed: number;
    heapTotal: number;
    external: number;
  };
  handles: {
    active: number;
    requests: number;
  };
  scheduler: HealthSchedulerSnapshot;
  latestMigration: { name: string; applied_at: string } | null;
  /** Bytes in the SQLite WAL. Null when the file is absent. */
  walBytes: number | null;
  /** App-level quote cache entries. The multi-GB dev heap is not this map. */
  quoteCacheEntries: number;
  /** `production` when the login launcher is serving `next start`. */
  runtime: "production" | "development";
  dbPath?: string;
};

type ProcWithHandles = NodeJS.Process & {
  _getActiveHandles?: () => unknown[];
  _getActiveRequests?: () => unknown[];
};

export function countOpenHandles(proc: ProcWithHandles = process): { active: number; requests: number } {
  return {
    active: proc._getActiveHandles?.().length ?? 0,
    requests: proc._getActiveRequests?.().length ?? 0,
  };
}

export function readProcessVitals(nowUptimeSec = Math.round(process.uptime())) {
  const mem = process.memoryUsage();
  return {
    pid: process.pid,
    uptimeSec: nowUptimeSec,
    memory: {
      rss: mem.rss,
      heapUsed: mem.heapUsed,
      heapTotal: mem.heapTotal,
      external: mem.external,
    },
    handles: countOpenHandles(),
  };
}

export function buildHealthReport(input: {
  vitals?: ReturnType<typeof readProcessVitals>;
  scheduler: HealthSchedulerSnapshot;
  latestMigration: { name: string; applied_at: string } | null;
  walBytes?: number | null;
  quoteCacheEntries?: number;
  runtime?: "production" | "development";
  dbPath?: string | null;
}): HealthReport {
  const vitals = input.vitals ?? readProcessVitals();
  const inFlightAgeMs = input.scheduler.inFlightAgeMs ?? 0;
  const oldestJobAgeMs = input.scheduler.oldestJobAgeMs ?? 0;
  const report: HealthReport = {
    ok: true,
    degraded: Math.max(inFlightAgeMs, oldestJobAgeMs) > SCHEDULER_STUCK_AFTER_MS,
    ...vitals,
    scheduler: { ...input.scheduler, inFlightAgeMs, oldestJobAgeMs },
    latestMigration: input.latestMigration,
    walBytes: input.walBytes ?? null,
    quoteCacheEntries: input.quoteCacheEntries ?? 0,
    runtime: input.runtime ?? (process.env.NODE_ENV === "production" ? "production" : "development"),
  };
  if (input.dbPath) report.dbPath = input.dbPath;
  return report;
}
