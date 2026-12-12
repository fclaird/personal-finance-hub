import type Database from "better-sqlite3";

import { getDb } from "@/lib/db";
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

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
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

/** Assemble the full quick-glance payload from upstream sources (the expensive fan-out). */
export async function buildGlancePayload(now: Date = new Date(), flavor: FlavorId = "main"): Promise<GlancePayload> {
  await ensureUsMarketIndexBenchmarks();
  const sessionYmd = glanceSessionYmd(now);
  const grid = await fetchCanonicalGlanceGrid(sessionYmd, now);
  const [portfolio, indexItems, futuresGlanceItems, alternateGlanceItems] = await Promise.all([
    fetchPortfolioGlanceCard(now, grid, flavor),
    fetchUsMarketIndexCards(now, grid),
    fetchRegionalGlanceItems(now),
    fetchGlanceAlternateCards(now, grid),
  ]);
  const russell2000 = alternateGlanceItems.find((item) => item.id === "russell2000") ?? null;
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
    items: [portfolio, ...indexItems],
    alternateGlanceItems,
    futuresGlanceItems: russell2000 ? [...futuresGlanceItems, russell2000] : futuresGlanceItems,
    updatedAt: now.toISOString(),
  };
}

type CacheRow = { payload_json: string; updated_at: string };

function readCacheRow(db: Database.Database, cacheKey: string, sessionYmd: string): CacheRow | null {
  const row = db
    .prepare(`SELECT payload_json, updated_at FROM glance_cache WHERE cache_key = ? AND session_ymd = ?`)
    .get(cacheKey, sessionYmd) as CacheRow | undefined;
  return row ?? null;
}

function writeCacheRow(db: Database.Database, cacheKey: string, sessionYmd: string, payload: GlancePayload): void {
  db.prepare(
    `
    INSERT INTO glance_cache (cache_key, session_ymd, payload_json, updated_at)
    VALUES (@cache_key, @session_ymd, @payload_json, @updated_at)
    ON CONFLICT(cache_key, session_ymd) DO UPDATE SET
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at
  `,
  ).run({
    cache_key: cacheKey,
    session_ymd: sessionYmd,
    payload_json: JSON.stringify(payload),
    updated_at: payload.updatedAt,
  });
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
}

function parsePayload(row: CacheRow): GlancePayload | null {
  try {
    return JSON.parse(row.payload_json) as GlancePayload;
  } catch {
    return null;
  }
}

const inflight = new Map<string, Promise<GlancePayload>>();

function inflightKey(flavor: FlavorId, sessionYmd: string): string {
  return `${flavor}:${sessionYmd}`;
}

async function rebuildAndStore(now: Date, sessionYmd: string, flavor: FlavorId): Promise<GlancePayload> {
  const key = inflightKey(flavor, sessionYmd);
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = (async () => {
    const payload = await buildGlancePayload(now, flavor);
    try {
      writeCacheRow(getDb(), glanceCacheKey(flavor), sessionYmd, payload);
    } catch (e) {
      logError("glance_cache_write", e);
    }
    return payload;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export async function getGlancePayloadCached(now: Date = new Date(), flavor: FlavorId = "main"): Promise<GlancePayload> {
  const sessionYmd = glanceSessionYmd(now);
  const cacheKey = glanceCacheKey(flavor);
  const db = getDb();
  const row = readCacheRow(db, cacheKey, sessionYmd);
  const cached = row ? parsePayload(row) : null;

  if (!cached) {
    return rebuildAndStore(now, sessionYmd, flavor);
  }

  const ageMs = now.getTime() - new Date(row!.updated_at).getTime();
  const freshMs = isUsEquityRegularSessionOpen(now) ? FRESH_MS_OPEN : FRESH_MS_CLOSED;
  if (ageMs > freshMs) {
    void rebuildAndStore(now, sessionYmd, flavor).catch((e) => logError("glance_cache_revalidate", e));
  }
  return cached;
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

export async function warmGlanceCache(now: Date = new Date(), deps: GlanceWarmDeps = {}): Promise<GlanceWarmResult> {
  await yieldToEventLoop();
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
  for (const flavor of FLAVOR_IDS) {
    await yieldToEventLoop();
    try {
      const sessionYmd = glanceSessionYmd(now);
      if (build) {
        const payload = await build(now, flavor);
        writeCacheRow(db, glanceCacheKey(flavor), sessionYmd, payload);
      } else {
        await rebuildAndStore(now, sessionYmd, flavor);
      }
      stored += 1;
    } catch (e) {
      logError("glance_cache_warm", e);
    }
  }
  if (stored === FLAVOR_IDS.length) clock.fingerprint = fingerprint;
  return { warmed: stored > 0, reason: "changed" };
}
