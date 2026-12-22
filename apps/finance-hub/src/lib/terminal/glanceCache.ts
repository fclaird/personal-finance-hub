import type Database from "better-sqlite3";

import { getDb } from "@/lib/db";
import { bridgeLog, yieldEventLoop } from "@/lib/eventLoopDiag";
import { prepareCached } from "@/lib/dbPragmas";
import { FLAVOR_IDS, type FlavorId } from "@/lib/flavor";
import { logError } from "@/lib/log";
import type { UsMarketGlanceItem } from "@/app/components/terminal/MarketGlanceCard";
import { fetchGlanceAlternateCards } from "@/lib/market/fetchGlanceAlternateCards";
import { glanceChartContext } from "@/lib/market/glanceExtendedHours";
import { fetchRegionalGlanceItems } from "@/lib/market/regionalGlanceItems";
import { formatGlanceSessionLabel, glanceSessionUsesPriorDay, glanceSessionYmd } from "@/lib/market/glanceSession";
import { fetchCanonicalGlanceGrid } from "@/lib/market/glanceSessionGrid";
import { isUsEquityRegularSessionOpen, usEquitySessionStatus } from "@/lib/market/usEquitySession";
import { ensureUsMarketIndexBenchmarks, fetchUsMarketIndexCards } from "@/lib/market/usMarketIndices";
import { fetchPortfolioGlanceCard } from "@/lib/terminal/portfolioGlance";

export function glanceCacheKey(flavor: FlavorId): string {
  return `us-markets:${flavor}`;
}

/** Serve cached payloads younger than this without revalidating. */
const FRESH_MS_OPEN = 30_000;
const FRESH_MS_CLOSED = 5 * 60_000;

/** Scheduler warm cadence once inputs have changed. */
export const GLANCE_WARM_RTH_MS = 5 * 60_000;
export const GLANCE_WARM_CLOSED_MS = 30 * 60_000;

export type GlanceWarmClock = {
  lastAt: number;
  fingerprint: string | null;
};

export type GlanceWarmReason = "changed" | "unchanged" | "throttled";

const glanceWarmClock: GlanceWarmClock = { lastAt: 0, fingerprint: null };

export function resetGlanceWarmClock(): void {
  glanceWarmClock.lastAt = 0;
  glanceWarmClock.fingerprint = null;
}

const glanceWarmInFlight = new WeakMap<GlanceWarmClock, Promise<GlanceWarmResult>>();
let glanceWarmRuns = 0;
let glanceWarmAbort = false;
let glanceWarmDeadline = 0;

/** Stop a rebuild after the job watchdog fires so leftover SQLite work cannot keep freezing HTTP. */
export const GLANCE_WARM_DEADLINE_MS = 110_000;

export function glanceWarmIsRunning(): boolean {
  return glanceWarmRuns > 0;
}

export function abortGlanceWarm(): void {
  glanceWarmAbort = true;
}

export function glanceWarmShouldStop(): boolean {
  if (glanceWarmRuns <= 0) return false;
  if (glanceWarmAbort) return true;
  return glanceWarmDeadline > 0 && Date.now() >= glanceWarmDeadline;
}

function throwIfGlanceWarmStopped(): void {
  if (glanceWarmShouldStop()) throw new Error("glance_warm_aborted");
}

export function resetGlanceWarmForTests(): void {
  resetGlanceWarmClock();
  glanceWarmInFlight.delete(glanceWarmClock);
  glanceWarmRuns = 0;
  glanceWarmAbort = false;
  glanceWarmDeadline = 0;
  inflight.clear();
  memoryCache.clear();
}

/**
 * Cheap signature of the rows a glance rebuild reads from SQLite.
 * Market prints that are not stored yet do not move this.
 */
export function glanceInputFingerprint(db: Database.Database): string {
  const values = db
    .prepare(
      `
      SELECT account_id, as_of, equity_value
      FROM account_value_points
      WHERE as_of = (SELECT MAX(as_of) FROM account_value_points)
      ORDER BY account_id
    `,
    )
    .all() as Array<{ account_id: string; as_of: string; equity_value: number }>;
  const holdings = db.prepare(`SELECT MAX(as_of) AS as_of FROM holding_snapshots`).get() as {
    as_of: string | null;
  };
  const quotes = db
    .prepare(`SELECT MAX(created_at) AS created_at FROM price_points WHERE provider = 'schwab'`)
    .get() as { created_at: string | null };
  const valuePart = values.map((row) => `${row.account_id}:${row.as_of}:${row.equity_value}`).join(",");
  return `${valuePart}|${holdings?.as_of ?? ""}|${quotes?.created_at ?? ""}`;
}

/**
 * Unchanged inputs skip the warm. A change still waits out the session window
 * so a quote tick does not rebuild every scheduler minute.
 */
export function decideGlanceWarm(input: {
  now: number;
  rth: boolean;
  fingerprint: string;
  clock: GlanceWarmClock;
}): { warm: boolean; reason: GlanceWarmReason } {
  if (input.clock.fingerprint != null && input.clock.fingerprint === input.fingerprint) {
    return { warm: false, reason: "unchanged" };
  }
  const windowMs = input.rth ? GLANCE_WARM_RTH_MS : GLANCE_WARM_CLOSED_MS;
  if (input.clock.lastAt > 0 && input.now - input.clock.lastAt < windowMs) {
    return { warm: false, reason: "throttled" };
  }
  return { warm: true, reason: "changed" };
}

export type GlancePayload = {
  ok: true;
  session: {
    headline: string;
    detail: string;
    isOpen: boolean;
    sessionYmd: string;
    chartYmd: string;
    sessionLabel: string;
    showingPriorSession: boolean;
  };
  items: UsMarketGlanceItem[];
  alternateGlanceItems: UsMarketGlanceItem[];
  futuresGlanceItems: UsMarketGlanceItem[];
  updatedAt: string;
};

export type GlanceMarketCards = {
  grid: Awaited<ReturnType<typeof fetchCanonicalGlanceGrid>>;
  indexItems: UsMarketGlanceItem[];
  futuresGlanceItems: UsMarketGlanceItem[];
  alternateGlanceItems: UsMarketGlanceItem[];
};

/** Market tiles do not depend on flavor. Build them once per warm. */
export async function buildGlanceMarketCards(now: Date = new Date()): Promise<GlanceMarketCards> {
  throwIfGlanceWarmStopped();
  await ensureUsMarketIndexBenchmarks();
  await yieldEventLoop();
  throwIfGlanceWarmStopped();
  const sessionYmd = glanceSessionYmd(now);
  const grid = await fetchCanonicalGlanceGrid(sessionYmd, now);
  await yieldEventLoop();
  throwIfGlanceWarmStopped();
  const indexItems = await fetchUsMarketIndexCards(now, grid);
  await yieldEventLoop();
  throwIfGlanceWarmStopped();
  const futuresGlanceItems = await fetchRegionalGlanceItems(now);
  await yieldEventLoop();
  throwIfGlanceWarmStopped();
  const alternateGlanceItems = await fetchGlanceAlternateCards(now, grid);
  await yieldEventLoop();
  return { grid, indexItems, futuresGlanceItems, alternateGlanceItems };
}

/** Assemble the full quick-glance payload from upstream sources (the expensive fan-out). */
export async function buildGlancePayload(
  now: Date = new Date(),
  flavor: FlavorId = "main",
  market?: GlanceMarketCards,
): Promise<GlancePayload> {
  const cards = market ?? (await buildGlanceMarketCards(now));
  throwIfGlanceWarmStopped();
  const sessionYmd = glanceSessionYmd(now);
  const portfolio = await fetchPortfolioGlanceCard(now, cards.grid, flavor);
  await yieldEventLoop();
  throwIfGlanceWarmStopped();
  const russell2000 = cards.alternateGlanceItems.find((item) => item.id === "russell2000") ?? null;
  const session = usEquitySessionStatus(now);
  const chartCtx = glanceChartContext(now);
  const sessionLabel = formatGlanceSessionLabel(sessionYmd);
  return {
    ok: true,
    session: {
      ...session,
      sessionYmd,
      chartYmd: chartCtx.chartYmd,
      sessionLabel,
      showingPriorSession: glanceSessionUsesPriorDay(now),
    },
    items: [portfolio, ...cards.indexItems],
    alternateGlanceItems: cards.alternateGlanceItems,
    futuresGlanceItems: russell2000 ? [...cards.futuresGlanceItems, russell2000] : cards.futuresGlanceItems,
    updatedAt: now.toISOString(),
  };
}

type CacheRow = { payload_json: string; series_json: string | null; updated_at: string };

type SeriesSlot = { series: UsMarketGlanceItem["series"]; extendedSeries: UsMarketGlanceItem["extendedSeries"] | null };

type SeriesBundle = {
  items: SeriesSlot[];
  alternateGlanceItems: SeriesSlot[];
  futuresGlanceItems: SeriesSlot[];
};

function seriesSlot(item: UsMarketGlanceItem): SeriesSlot {
  return { series: item.series ?? [], extendedSeries: item.extendedSeries ?? null };
}

function shellItem(item: UsMarketGlanceItem): UsMarketGlanceItem {
  const { extendedSeries: _extended, ...rest } = item;
  return { ...rest, series: [] };
}

/** Series live in their own row so a last-price tick does not rewrite the charts. */
export function splitGlancePayload(payload: GlancePayload): { shell: GlancePayload; series: SeriesBundle } {
  return {
    shell: {
      ...payload,
      items: payload.items.map(shellItem),
      alternateGlanceItems: payload.alternateGlanceItems.map(shellItem),
      futuresGlanceItems: payload.futuresGlanceItems.map(shellItem),
    },
    series: {
      items: payload.items.map(seriesSlot),
      alternateGlanceItems: payload.alternateGlanceItems.map(seriesSlot),
      futuresGlanceItems: payload.futuresGlanceItems.map(seriesSlot),
    },
  };
}

function graftItems(items: UsMarketGlanceItem[], slots: SeriesSlot[] | undefined): UsMarketGlanceItem[] {
  if (!slots || slots.length === 0) return items;
  return items.map((item, i) => {
    const slot = slots[i];
    if (!slot) return item;
    const next: UsMarketGlanceItem = { ...item, series: slot.series ?? item.series };
    if (slot.extendedSeries && slot.extendedSeries.length > 0) next.extendedSeries = slot.extendedSeries;
    return next;
  });
}

export function mergeGlancePayload(shell: GlancePayload, series: SeriesBundle | null): GlancePayload {
  if (!series) return shell;
  return {
    ...shell,
    items: graftItems(shell.items, series.items),
    alternateGlanceItems: graftItems(shell.alternateGlanceItems, series.alternateGlanceItems),
    futuresGlanceItems: graftItems(shell.futuresGlanceItems, series.futuresGlanceItems),
  };
}

function readCacheRow(db: Database.Database, cacheKey: string, sessionYmd: string): CacheRow | null {
  const row = db
    .prepare(
      `
      SELECT c.payload_json, c.updated_at, s.series_json
      FROM glance_cache c
      LEFT JOIN glance_cache_series s
        ON s.cache_key = c.cache_key AND s.session_ymd = c.session_ymd
      WHERE c.cache_key = ? AND c.session_ymd = ?
    `,
    )
    .get(cacheKey, sessionYmd) as CacheRow | undefined;
  return row ?? null;
}

function readLatestCacheRow(db: Database.Database, cacheKey: string): (CacheRow & { session_ymd: string }) | null {
  const row = db
    .prepare(
      `
      SELECT c.session_ymd, c.payload_json, c.updated_at, s.series_json
      FROM glance_cache c
      LEFT JOIN glance_cache_series s
        ON s.cache_key = c.cache_key AND s.session_ymd = c.session_ymd
      WHERE c.cache_key = ?
      ORDER BY c.session_ymd DESC
      LIMIT 1
    `,
    )
    .get(cacheKey) as (CacheRow & { session_ymd: string }) | undefined;
  return row ?? null;
}

/** Ignore updatedAt so a warm tick does not rewrite an unchanged glance JSON. */
export function glancePayloadChanged(prevJson: string | null, next: GlancePayload): boolean {
  if (!prevJson) return true;
  try {
    const prev = JSON.parse(prevJson) as GlancePayload;
    const { updatedAt: _prevAt, ...prevBody } = prev;
    const { updatedAt: _nextAt, ...nextBody } = next;
    return JSON.stringify(prevBody) !== JSON.stringify(nextBody);
  } catch {
    return true;
  }
}

export type GlancePersistResult = {
  wroteShell: boolean;
  wroteSeries: boolean;
  shellBytes: number;
  seriesBytes: number;
};

/**
 * Store a glance payload. The shell row holds prices and labels. The series
 * row holds the chart points and is skipped when those points did not change.
 */
export function persistGlancePayload(
  db: Database.Database,
  cacheKey: string,
  sessionYmd: string,
  payload: GlancePayload,
): GlancePersistResult {
  const { shell, series } = splitGlancePayload(payload);
  const stringifyStarted = Date.now();
  const shellJson = JSON.stringify(shell);
  const seriesJson = JSON.stringify(series);
  const stringifyMs = Date.now() - stringifyStarted;
  if (stringifyMs >= 50) {
    bridgeLog(
      `glance_json ms=${stringifyMs} shell_bytes=${shellJson.length} series_bytes=${seriesJson.length} key=${cacheKey}`,
    );
  }
  const prev = readCacheRow(db, cacheKey, sessionYmd);
  const wroteSeries = !prev || prev.series_json !== seriesJson;
  const wroteShell = !prev || glancePayloadChanged(prev.payload_json, shell);
  if (wroteShell || wroteSeries) {
    const tx = db.transaction(() => {
      if (wroteSeries) {
        prepareCached(
          db,
          "glance_series_upsert",
          `
          INSERT INTO glance_cache_series (cache_key, session_ymd, series_json)
          VALUES (@cache_key, @session_ymd, @series_json)
          ON CONFLICT(cache_key, session_ymd) DO UPDATE SET
            series_json = excluded.series_json
            WHERE glance_cache_series.series_json IS NOT excluded.series_json
        `,
        ).run({ cache_key: cacheKey, session_ymd: sessionYmd, series_json: seriesJson });
      }
      if (wroteShell || wroteSeries) {
        prepareCached(
          db,
          "glance_shell_upsert",
          `
          INSERT INTO glance_cache (cache_key, session_ymd, payload_json, updated_at)
          VALUES (@cache_key, @session_ymd, @payload_json, @updated_at)
          ON CONFLICT(cache_key, session_ymd) DO UPDATE SET
            payload_json = excluded.payload_json,
            updated_at = excluded.updated_at
            WHERE glance_cache.payload_json IS NOT excluded.payload_json
               OR glance_cache.updated_at IS NOT excluded.updated_at
        `,
        ).run({
          cache_key: cacheKey,
          session_ymd: sessionYmd,
          payload_json: shellJson,
          updated_at: payload.updatedAt,
        });
      }
      db.prepare(
        `
        DELETE FROM glance_cache
        WHERE cache_key = @cache_key
          AND session_ymd NOT IN (
            SELECT session_ymd FROM glance_cache WHERE cache_key = @cache_key
            ORDER BY session_ymd DESC LIMIT 2
          )
      `,
      ).run({ cache_key: cacheKey });
      db.prepare(
        `
        DELETE FROM glance_cache_series
        WHERE cache_key = @cache_key
          AND session_ymd NOT IN (
            SELECT session_ymd FROM glance_cache WHERE cache_key = @cache_key
          )
      `,
      ).run({ cache_key: cacheKey });
    });
    tx();
  }
  return { wroteShell, wroteSeries, shellBytes: shellJson.length, seriesBytes: seriesJson.length };
}

function writeCacheRow(db: Database.Database, cacheKey: string, sessionYmd: string, payload: GlancePayload): void {
  persistGlancePayload(db, cacheKey, sessionYmd, payload);
  rememberPayload(cacheKey, sessionYmd, payload);
}

async function writeCacheRowYielding(
  db: Database.Database,
  cacheKey: string,
  sessionYmd: string,
  payload: GlancePayload,
): Promise<void> {
  await yieldEventLoop();
  writeCacheRow(db, cacheKey, sessionYmd, payload);
  await yieldEventLoop();
}

type MemoryGlance = { sessionYmd: string; payload: GlancePayload; updatedAt: string };
const memoryCache = new Map<string, MemoryGlance>();

function rememberPayload(cacheKey: string, sessionYmd: string, payload: GlancePayload): void {
  memoryCache.set(cacheKey, { sessionYmd, payload, updatedAt: payload.updatedAt });
}

function memoryPayload(cacheKey: string): MemoryGlance | null {
  return memoryCache.get(cacheKey) ?? null;
}

function parsePayload(row: CacheRow): GlancePayload | null {
  try {
    const shell = JSON.parse(row.payload_json) as GlancePayload;
    if (!row.series_json) return shell;
    return mergeGlancePayload(shell, JSON.parse(row.series_json) as SeriesBundle);
  } catch {
    return null;
  }
}

const inflight = new Map<string, Promise<GlancePayload>>();

function inflightKey(flavor: FlavorId, sessionYmd: string): string {
  return `${flavor}:${sessionYmd}`;
}

async function rebuildAndStore(
  now: Date,
  sessionYmd: string,
  flavor: FlavorId,
  market?: GlanceMarketCards,
): Promise<GlancePayload> {
  const key = inflightKey(flavor, sessionYmd);
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = (async () => {
    throwIfGlanceWarmStopped();
    const payload = await buildGlancePayload(now, flavor, market);
    await yieldEventLoop();
    throwIfGlanceWarmStopped();
    try {
      await writeCacheRowYielding(getDb(), glanceCacheKey(flavor), sessionYmd, payload);
    } catch (e) {
      logError("glance_cache_write", e);
    }
    return payload;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

function revalidateGlance(now: Date, sessionYmd: string, flavor: FlavorId): void {
  void rebuildAndStore(now, sessionYmd, flavor).catch((e) => logError("glance_cache_revalidate", e));
}

export async function getGlancePayloadCached(now: Date = new Date(), flavor: FlavorId = "main"): Promise<GlancePayload> {
  const sessionYmd = glanceSessionYmd(now);
  const cacheKey = glanceCacheKey(flavor);
  const memory = memoryPayload(cacheKey);
  if (memory) {
    const ageMs = now.getTime() - new Date(memory.updatedAt).getTime();
    const freshMs = isUsEquityRegularSessionOpen(now) ? FRESH_MS_OPEN : FRESH_MS_CLOSED;
    if (memory.sessionYmd !== sessionYmd || ageMs > freshMs) revalidateGlance(now, sessionYmd, flavor);
    return memory.payload;
  }

  const db = getDb();
  const row = readCacheRow(db, cacheKey, sessionYmd);
  const cached = row ? parsePayload(row) : null;

  if (cached) {
    rememberPayload(cacheKey, sessionYmd, cached);
    const ageMs = now.getTime() - new Date(row!.updated_at).getTime();
    const freshMs = isUsEquityRegularSessionOpen(now) ? FRESH_MS_OPEN : FRESH_MS_CLOSED;
    if (ageMs > freshMs) revalidateGlance(now, sessionYmd, flavor);
    return cached;
  }

  // A new session with no row yet should still paint the last stored glance
  // instead of waiting behind a warm that can take tens of seconds.
  const staleRow = readLatestCacheRow(db, cacheKey);
  const stale = staleRow ? parsePayload(staleRow) : null;
  if (stale) {
    rememberPayload(cacheKey, staleRow!.session_ymd, stale);
    revalidateGlance(now, sessionYmd, flavor);
    return stale;
  }

  if (glanceWarmIsRunning() || inflight.has(inflightKey(flavor, sessionYmd))) {
    const pending = inflight.get(inflightKey(flavor, sessionYmd));
    if (pending) return pending;
    const started = Date.now();
    while (glanceWarmIsRunning() && Date.now() - started < 2_000) {
      await yieldEventLoop();
      const memoryNow = memoryPayload(cacheKey);
      if (memoryNow) return memoryNow.payload;
      const waiting = inflight.get(inflightKey(flavor, sessionYmd));
      if (waiting) return waiting;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const memoryAfterWait = memoryPayload(cacheKey);
    if (memoryAfterWait) return memoryAfterWait.payload;
    const staleAfterWait = readLatestCacheRow(db, cacheKey);
    const stalePayload = staleAfterWait ? parsePayload(staleAfterWait) : null;
    if (stalePayload) {
      rememberPayload(cacheKey, staleAfterWait!.session_ymd, stalePayload);
      return stalePayload;
    }
  }
  return rebuildAndStore(now, sessionYmd, flavor);
}

export type GlanceWarmDeps = {
  db?: Database.Database;
  rth?: boolean;
  clock?: GlanceWarmClock;
  /** Test seam. Production omits this and builds from live quotes and holdings. */
  build?: (now: Date, flavor: FlavorId) => Promise<GlancePayload>;
};

export type GlanceWarmResult = {
  warmed: boolean;
  reason: GlanceWarmReason;
};

async function pauseWhileSchedulerTickRuns(): Promise<void> {
  // glance_warm is started after the tick releases its overlap lock, then keeps
  // running into the next minute. A synchronous read here and a synchronous
  // read in that tick share one connection and freeze the event loop. Wait the
  // tick out, yielding so HTTP can run, but don't sit past the job watchdog.
  const started = Date.now();
  while (Date.now() - started < 15_000) {
    const tick = (globalThis as { __fhScheduler?: { inFlight?: boolean } }).__fhScheduler;
    if (!tick?.inFlight) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function warmGlanceCacheOnce(now: Date, deps: GlanceWarmDeps): Promise<GlanceWarmResult> {
  glanceWarmAbort = false;
  glanceWarmDeadline = Date.now() + GLANCE_WARM_DEADLINE_MS;
  await yieldEventLoop();
  await pauseWhileSchedulerTickRuns();
  throwIfGlanceWarmStopped();
  const db = deps.db ?? getDb();
  const clock = deps.clock ?? glanceWarmClock;
  const rth = deps.rth ?? isUsEquityRegularSessionOpen(now);
  const fingerprint = glanceInputFingerprint(db);
  const decision = decideGlanceWarm({ now: now.getTime(), rth, fingerprint, clock });
  if (!decision.warm) return { warmed: false, reason: decision.reason };

  // Back off even when a flavor fails, so the next tick does not start another rebuild.
  clock.lastAt = now.getTime();
  const build = deps.build;
  let stored = 0;
  let market: GlanceMarketCards | undefined;
  for (const flavor of FLAVOR_IDS) {
    await yieldEventLoop();
    await pauseWhileSchedulerTickRuns();
    throwIfGlanceWarmStopped();
    try {
      const sessionYmd = glanceSessionYmd(now);
      if (build) {
        const payload = await build(now, flavor);
        throwIfGlanceWarmStopped();
        await writeCacheRowYielding(db, glanceCacheKey(flavor), sessionYmd, payload);
      } else {
        if (!market) market = await buildGlanceMarketCards(now);
        await rebuildAndStore(now, sessionYmd, flavor, market);
      }
      stored += 1;
      await yieldEventLoop();
    } catch (e) {
      if (e instanceof Error && e.message === "glance_warm_aborted") throw e;
      logError("glance_cache_warm", e);
    }
  }
  if (stored === FLAVOR_IDS.length) clock.fingerprint = fingerprint;
  return { warmed: stored > 0, reason: "changed" };
}

export async function warmGlanceCache(now: Date = new Date(), deps: GlanceWarmDeps = {}): Promise<GlanceWarmResult> {
  const clock = deps.clock ?? glanceWarmClock;
  const existing = glanceWarmInFlight.get(clock);
  if (existing) return existing;
  glanceWarmRuns += 1;
  const pending = warmGlanceCacheOnce(now, deps).finally(() => {
    glanceWarmRuns = Math.max(0, glanceWarmRuns - 1);
    glanceWarmDeadline = 0;
    if (glanceWarmInFlight.get(clock) === pending) glanceWarmInFlight.delete(clock);
  });
  glanceWarmInFlight.set(clock, pending);
  return pending;
}

/** Closed sessions use the same window as the reader so a warm tick does not rebuild a fresh cache. */
export function glanceWarmFreshMs(now: Date): number {
  return isUsEquityRegularSessionOpen(now) ? FRESH_MS_OPEN : FRESH_MS_CLOSED;
}
