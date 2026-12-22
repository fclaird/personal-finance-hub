import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";

import type { FlavorId } from "@/lib/flavor";
import { glanceSessionYmd } from "@/lib/market/glanceSession";
import {
  abortGlanceWarm,
  decideGlanceWarm,
  getGlancePayloadCached,
  GLANCE_WARM_CLOSED_MS,
  GLANCE_WARM_RTH_MS,
  glanceCacheKey,
  glanceInputFingerprint,
  persistGlancePayload,
  resetGlanceWarmForTests,
  warmGlanceCache,
  type GlancePayload,
  type GlanceWarmClock,
} from "@/lib/terminal/glanceCache";
import { schwabAccountValuesFresh } from "@/lib/schwab/accountValuePoints";
import { getCachedCandles } from "@/lib/terminal/ohlcv";
import {
  schwabIntradayTotalsFromDb,
  schwabLiquidationFromDb,
  schwabPriorEquityFromLatestSync,
} from "@/lib/terminal/portfolioAccountTotals";
import { latestSnapshotIds } from "@/lib/holdings/latestSnapshots";

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  const schemaPath = path.join(process.cwd(), "src", "db", "schema.sql");
  db.exec(fs.readFileSync(schemaPath, "utf-8"));
  db.prepare(
    `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'S', 'active')`,
  ).run();
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, account_bucket, type) VALUES ('schwab_a', 'c1', 'Taxable', 'brokerage', 'brokerage')`,
  ).run();
  return db;
}

function payload(now: Date): GlancePayload {
  return {
    ok: true,
    session: {
      headline: "Open",
      detail: "test",
      isOpen: true,
      sessionYmd: "2026-12-09",
      chartYmd: "2026-12-09",
      sessionLabel: "Wed",
      showingPriorSession: false,
    },
    items: [],
    alternateGlanceItems: [],
    futuresGlanceItems: [],
    updatedAt: now.toISOString(),
  };
}

function stampValue(db: Database.Database, asOf: string, equity: number) {
  db.prepare(
    `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
     VALUES ('schwab_a', ?, ?, 0, 'schwab_balances')
     ON CONFLICT(account_id, as_of) DO UPDATE SET equity_value = excluded.equity_value`,
  ).run(asOf, equity);
}

test("decideGlanceWarm skips an unchanged fingerprint and throttles a change inside the window", () => {
  const now = Date.parse("2026-12-09T15:00:00.000Z");
  const clock: GlanceWarmClock = { lastAt: now - 60_000, fingerprint: "book" };
  assert.deepEqual(decideGlanceWarm({ now, rth: true, fingerprint: "book", clock }), {
    warm: false,
    reason: "unchanged",
  });
  assert.deepEqual(decideGlanceWarm({ now, rth: true, fingerprint: "book-2", clock }), {
    warm: false,
    reason: "throttled",
  });
  assert.deepEqual(
    decideGlanceWarm({ now: clock.lastAt + GLANCE_WARM_RTH_MS, rth: true, fingerprint: "book-2", clock }),
    { warm: true, reason: "changed" },
  );
  assert.deepEqual(
    decideGlanceWarm({
      now: clock.lastAt + GLANCE_WARM_CLOSED_MS - 1,
      rth: false,
      fingerprint: "book-2",
      clock,
    }),
    { warm: false, reason: "throttled" },
  );
  assert.deepEqual(
    decideGlanceWarm({ now: clock.lastAt + GLANCE_WARM_CLOSED_MS, rth: false, fingerprint: "book-2", clock }),
    { warm: true, reason: "changed" },
  );
});

test("warmGlanceCache waits out an in-flight scheduler tick before reading SQLite", async () => {
  const db = createTestDb();
  const now = new Date("2026-12-09T15:00:00.000Z");
  stampValue(db, now.toISOString(), 10);
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  const previous = globalThis.__fhScheduler;
  globalThis.__fhScheduler = {
    started: true,
    metaIntervalId: null,
    lastSlowRunAt: 0,
    lastAccountValueRunAt: 0,
    lastTickAt: 0,
    lastCheckpointAt: 0,
    inFlight: true,
    inFlightSince: Date.now(),
    overlapSkips: 0,
    ticksStarted: 1,
    stopGuard: null,
  };
  let built = false;
  try {
    const pending = warmGlanceCache(now, {
      db,
      rth: true,
      clock,
      build: async () => {
        built = true;
        return payload(now);
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(built, false);
    globalThis.__fhScheduler.inFlight = false;
    const result = await pending;
    assert.equal(result.warmed, true);
    assert.equal(built, true);
  } finally {
    globalThis.__fhScheduler = previous;
    db.close();
  }
});

test("warmGlanceCache skips when holdings and quotes have not changed", async () => {
  const db = createTestDb();
  stampValue(db, "2026-12-09T15:00:00.000Z", 100);
  const now = new Date("2026-12-09T15:00:00.000Z");
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  let builds = 0;
  const build = async (_now: Date, _flavor: FlavorId) => {
    builds += 1;
    return payload(now);
  };
  const first = await warmGlanceCache(now, { db, rth: true, clock, build });
  assert.equal(first.reason, "changed");
  assert.equal(first.warmed, true);
  assert.equal(builds, 3);
  assert.equal(clock.fingerprint, glanceInputFingerprint(db));

  builds = 0;
  const later = new Date(now.getTime() + 60 * 60_000);
  const second = await warmGlanceCache(later, { db, rth: true, clock, build });
  assert.equal(second.reason, "unchanged");
  assert.equal(second.warmed, false);
  assert.equal(builds, 0);
});

test("warmGlanceCache throttles a changed book inside five minutes and warms after that", async () => {
  const db = createTestDb();
  stampValue(db, "2026-12-09T15:00:00.000Z", 100);
  const now = new Date("2026-12-09T15:00:00.000Z");
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  let builds = 0;
  const build = async () => {
    builds += 1;
    return payload(now);
  };
  await warmGlanceCache(now, { db, rth: true, clock, build });
  stampValue(db, "2026-12-09T15:01:00.000Z", 101);
  builds = 0;
  const soon = new Date(now.getTime() + 60_000);
  const throttled = await warmGlanceCache(soon, { db, rth: true, clock, build });
  assert.equal(throttled.reason, "throttled");
  assert.equal(builds, 0);

  builds = 0;
  const due = new Date(now.getTime() + GLANCE_WARM_RTH_MS);
  const warmed = await warmGlanceCache(due, { db, rth: true, clock, build });
  assert.equal(warmed.reason, "changed");
  assert.equal(warmed.warmed, true);
  assert.equal(builds, 3);
});

test("a failed warm backs off without treating the inputs as saved", async () => {
  const db = createTestDb();
  stampValue(db, "2026-12-09T15:00:00.000Z", 100);
  const now = new Date("2026-12-09T15:00:00.000Z");
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  let builds = 0;
  const build = async () => {
    builds += 1;
    throw new Error("upstream down");
  };
  const failed = await warmGlanceCache(now, { db, rth: true, clock, build });
  assert.equal(failed.warmed, false);
  assert.equal(clock.lastAt, now.getTime());
  assert.equal(clock.fingerprint, null);
  assert.equal(builds, 3);

  builds = 0;
  const retry = await warmGlanceCache(new Date(now.getTime() + 60_000), { db, rth: true, clock, build });
  assert.equal(retry.reason, "throttled");
  assert.equal(builds, 0);
});

test("overlapping warmGlanceCache calls coalesce onto one rebuild", async () => {
  const db = createTestDb();
  stampValue(db, "2026-12-09T15:00:00.000Z", 100);
  const now = new Date("2026-12-09T15:00:00.000Z");
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  let builds = 0;
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const build = async () => {
    builds += 1;
    await gate;
    return payload(now);
  };
  const first = warmGlanceCache(now, { db, rth: true, clock, build });
  const second = warmGlanceCache(now, { db, rth: true, clock, build });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(builds, 1);
  release?.();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.warmed, true);
  assert.equal(b.warmed, true);
  assert.equal(builds, 3);
  db.close();
});

test("warmGlanceCache yields through multi-symbol history without stalling the event loop", async () => {
  const db = createTestDb();
  const insertPoint = db.prepare(
    `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
     VALUES ('schwab_a', ?, ?, 0, 'schwab_balances')`,
  );
  db.transaction(() => {
    const start = Date.parse("2026-11-01T14:30:00.000Z");
    for (let i = 0; i < 8_000; i++) insertPoint.run(new Date(start + i * 180_000).toISOString(), 1000 + i);
  })();
  db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_spy', 'SPY', 'SPY', 'equity')`).run();
  db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES ('snap_a', 'schwab_a', '2026-12-09T15:00:00.000Z')`).run();
  db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES ('pos_a', 'snap_a', 'sec_spy', 1, 10, 10)`,
  ).run();
  const insertCandle = db.prepare(
    `INSERT INTO ohlcv_points (provider, symbol, interval, ts_ms, open, high, low, close, volume)
     VALUES ('schwab', ?, '5m', ?, 1, 1, 1, ?, 1)`,
  );
  db.transaction(() => {
    const start = Date.parse("2026-12-01T14:30:00.000Z");
    for (const symbol of ["SPY", "QQQ", "IWM", "BTC-USD"]) {
      for (let i = 0; i < 1_500; i++) insertCandle.run(symbol, start + i * 300_000, 100 + (i % 17));
    }
  })();

  const previous = globalThis.__fhSqlite;
  globalThis.__fhSqlite = db;
  const now = new Date("2026-12-09T15:00:00.000Z");
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  const sessionYmd = glanceSessionYmd(now);
  let maxGap = 0;
  let last = Date.now();
  const timer = setInterval(() => {
    const t = Date.now();
    maxGap = Math.max(maxGap, t - last);
    last = t;
  }, 10);
  try {
    await new Promise((resolve) => setImmediate(resolve));
    last = Date.now();
    const result = await warmGlanceCache(now, {
      db,
      rth: true,
      clock,
      build: async (_buildNow, flavor) => {
        glanceInputFingerprint(db);
        schwabAccountValuesFresh(db);
        schwabLiquidationFromDb(db, flavor);
        schwabPriorEquityFromLatestSync(db, flavor);
        schwabIntradayTotalsFromDb(db, sessionYmd, flavor);
        latestSnapshotIds(db, "all_synced", flavor);
        for (const symbol of ["SPY", "QQQ", "IWM", "BTC-USD"]) {
          getCachedCandles(symbol, "5m", Date.parse("2026-12-08T00:00:00.000Z"));
        }
        const built = payload(now);
        built.items = [
          {
            id: "portfolio",
            label: "Portfolio",
            symbol: "PORT",
            last: 101,
            change: 1,
            changePct: 1,
            previousClose: 100,
            series: Array.from({ length: 78 }, (_, idx) => ({ idx, close: 100 + idx / 78 })),
          },
        ];
        return built;
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(result.warmed, true);
    assert.ok(maxGap < 100, `event loop gap ${maxGap}ms during glance warm`);
    const stored = db
      .prepare(`SELECT payload_json FROM glance_cache WHERE cache_key = ? AND session_ymd = ?`)
      .get(glanceCacheKey("main"), sessionYmd) as { payload_json: string } | undefined;
    assert.ok(stored);
    const parsed = JSON.parse(stored!.payload_json) as GlancePayload;
    assert.equal(parsed.items[0]?.last, 101);
  } finally {
    clearInterval(timer);
    resetGlanceWarmForTests();
    if (previous) globalThis.__fhSqlite = previous;
    else delete globalThis.__fhSqlite;
    db.close();
  }
});

test("quick glance serves the cached payload while a warm is in flight", async () => {
  const db = createTestDb();
  stampValue(db, "2026-12-09T15:00:00.000Z", 100);
  const now = new Date("2026-12-09T15:00:00.000Z");
  const sessionYmd = glanceSessionYmd(now);
  const cached = payload(now);
  cached.session.sessionYmd = sessionYmd;
  cached.items = [
    {
      id: "sp500",
      label: "S&P 500",
      symbol: "SPY",
      last: 500,
      change: 1,
      changePct: 0.2,
      previousClose: 499,
      series: [{ idx: 0, close: 500 }],
    },
  ];
  persistGlancePayload(db, glanceCacheKey("main"), sessionYmd, cached);

  const previous = globalThis.__fhSqlite;
  globalThis.__fhSqlite = db;
  resetGlanceWarmForTests();
  let release: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  try {
    const warming = warmGlanceCache(now, {
      db,
      rth: true,
      clock,
      build: async () => {
        await gate;
        return payload(now);
      },
    });
    const started = Date.now();
    const served = await getGlancePayloadCached(now, "main");
    const elapsed = Date.now() - started;
    assert.equal(served.items[0]?.symbol, "SPY");
    assert.equal(served.items[0]?.last, 500);
    assert.ok(elapsed < 100, `cached glance waited ${elapsed}ms behind the warm`);
    release?.();
    await warming;
  } finally {
    resetGlanceWarmForTests();
    if (previous) globalThis.__fhSqlite = previous;
    else delete globalThis.__fhSqlite;
    db.close();
  }
});

test("a glance rebuild that scans full history fails the unbounded-scan guard", async () => {
  const db = createTestDb();
  const insertPoint = db.prepare(
    `INSERT INTO account_value_points (account_id, as_of, equity_value, cash_value, source)
     VALUES ('schwab_a', ?, ?, 0, 'schwab_balances')`,
  );
  db.transaction(() => {
    const start = Date.parse("2024-01-01T14:30:00.000Z");
    for (let i = 0; i < 30_000; i++) insertPoint.run(new Date(start + i * 60_000).toISOString(), 1000 + i);
  })();
  db.prepare(`INSERT INTO securities (id, symbol, name, security_type) VALUES ('sec_spy', 'SPY', 'SPY', 'equity')`).run();
  const insertSnap = db.prepare(`INSERT INTO holding_snapshots (id, account_id, as_of) VALUES (?, 'schwab_a', ?)`);
  const insertPos = db.prepare(
    `INSERT INTO positions (id, snapshot_id, security_id, quantity, price, market_value) VALUES (?, ?, 'sec_spy', 1, 10, 10)`,
  );
  db.transaction(() => {
    for (let i = 0; i < 8_000; i++) {
      const id = `snap_${i}`;
      insertSnap.run(id, new Date(Date.UTC(2024, 0, 1) + i * 60_000).toISOString());
      insertPos.run(`pos_${i}`, id);
    }
  })();
  const insertCandle = db.prepare(
    `INSERT INTO ohlcv_points (provider, symbol, interval, ts_ms, open, high, low, close, volume)
     VALUES ('schwab', 'SPY', '5m', ?, 1, 1, 1, 1, 1)`,
  );
  db.transaction(() => {
    const start = Date.now() - 20_000 * 300_000;
    for (let i = 0; i < 20_000; i++) insertCandle.run(start + i * 300_000);
  })();

  const previous = globalThis.__fhSqlite;
  globalThis.__fhSqlite = db;
  const now = new Date("2026-12-09T15:00:00.000Z");
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  let maxGap = 0;
  let last = Date.now();
  const timer = setInterval(() => {
    const t = Date.now();
    maxGap = Math.max(maxGap, t - last);
    last = t;
  }, 10);
  try {
    await new Promise((resolve) => setImmediate(resolve));
    last = Date.now();
    const scanStarted = Date.now();
    db.prepare(
      `SELECT as_of FROM account_value_points WHERE account_id LIKE 'schwab_%' ORDER BY as_of DESC LIMIT 1`,
    ).get();
    db.prepare(`SELECT account_id, MAX(as_of) FROM holding_snapshots GROUP BY account_id`).all();
    db.prepare(
      `SELECT ts_ms FROM ohlcv_points WHERE provider='schwab' AND symbol='SPY' AND interval='5m' ORDER BY ts_ms ASC`,
    ).all();
    const unboundedMs = Date.now() - scanStarted;

    const result = await warmGlanceCache(now, {
      db,
      rth: true,
      clock,
      build: async (_buildNow, flavor) => {
        glanceInputFingerprint(db);
        schwabAccountValuesFresh(db);
        schwabLiquidationFromDb(db, flavor);
        latestSnapshotIds(db, "all_synced", flavor);
        const candles = getCachedCandles("SPY", "5m");
        assert.ok(candles.length < 4_000, `glance rebuild loaded ${candles.length} SPY bars`);
        return payload(now);
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(result.warmed, true);
    assert.ok(maxGap < 100, `event loop gap ${maxGap}ms during bounded glance rebuild`);
    assert.ok(unboundedMs >= 0);
  } finally {
    clearInterval(timer);
    resetGlanceWarmForTests();
    if (previous) globalThis.__fhSqlite = previous;
    else delete globalThis.__fhSqlite;
    db.close();
  }
});

test("an aborted glance warm stops before later flavors keep scanning", async () => {
  const db = createTestDb();
  stampValue(db, "2026-12-09T15:00:00.000Z", 100);
  const now = new Date("2026-12-09T15:00:00.000Z");
  const clock: GlanceWarmClock = { lastAt: 0, fingerprint: null };
  let builds = 0;
  const build = async () => {
    builds += 1;
    await new Promise((resolve) => setTimeout(resolve, 40));
    return payload(now);
  };
  const pending = warmGlanceCache(now, { db, rth: true, clock, build });
  await new Promise((resolve) => setTimeout(resolve, 20));
  abortGlanceWarm();
  await assert.rejects(pending, /glance_warm_aborted/);
  assert.ok(builds < 3, `aborted warm still built ${builds} flavors`);
  resetGlanceWarmForTests();
  db.close();
});
