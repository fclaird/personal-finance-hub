import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";

import type { FlavorId } from "@/lib/flavor";
import {
  decideGlanceWarm,
  GLANCE_WARM_CLOSED_MS,
  GLANCE_WARM_RTH_MS,
  glanceInputFingerprint,
  warmGlanceCache,
  type GlancePayload,
  type GlanceWarmClock,
} from "@/lib/terminal/glanceCache";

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
