import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";

import { maybePushPhoneCharts, type PhonePushEnv } from "@/lib/phoneCharts/push";
import type { PushClock } from "@/lib/phoneCharts/cadence";

const ENV: PhonePushEnv = {
  PHONE_CHARTS_URL: "https://charts.example",
  PHONE_CHARTS_TOKEN: "test-token",
};

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
  return db;
}

test("a refused phone upload backs off and does not store the content hash", async () => {
  const db = createTestDb();
  const clock: PushClock = { lastAt: 0, hash: null };
  const now = Date.parse("2026-12-09T15:00:00.000Z");
  let fetches = 0;
  const fetchImpl: typeof fetch = async () => {
    fetches += 1;
    return new Response(null, { status: 429 });
  };
  const opts = { flavor: "main" as const, dataMode: "schwab" as const, asOf: new Date(now).toISOString() };
  const failed = await maybePushPhoneCharts(opts, { db, env: ENV, fetchImpl, clock, now, rth: true, log() {}, logLine() {} });
  assert.equal(failed.ok, false);
  assert.equal(fetches, 1);
  assert.equal(clock.lastAt, now);
  assert.equal(clock.hash, null);

  const again = await maybePushPhoneCharts(opts, {
    db,
    env: ENV,
    fetchImpl,
    clock,
    now: now + 60_000,
    rth: true,
    log() {},
    logLine() {},
  });
  assert.equal(again.skipped, true);
  assert.equal(again.reason, "throttled");
  assert.equal(fetches, 1);
  assert.equal(clock.hash, null);
});

test("a successful phone upload stores the hash and the time", async () => {
  const db = createTestDb();
  const clock: PushClock = { lastAt: 0, hash: null };
  const now = Date.parse("2026-12-09T15:00:00.000Z");
  const sent = await maybePushPhoneCharts(
    { flavor: "main", dataMode: "schwab", asOf: new Date(now).toISOString() },
    {
      db,
      env: ENV,
      clock,
      now,
      rth: true,
      fetchImpl: async () => new Response(null, { status: 200 }),
      log() {},
      logLine() {},
    },
  );
  assert.equal(sent.ok, true);
  assert.equal(clock.lastAt, now);
  assert.equal(typeof clock.hash, "string");
  assert.ok((clock.hash ?? "").length > 0);
});

test("a disabled phone push does not move the clock", async () => {
  const db = createTestDb();
  const clock: PushClock = { lastAt: 0, hash: null };
  const skipped = await maybePushPhoneCharts(
    { flavor: "main", dataMode: "schwab", asOf: "2026-12-09T15:00:00.000Z" },
    { db, env: {}, clock, now: Date.parse("2026-12-09T15:00:00.000Z"), rth: true },
  );
  assert.equal(skipped.skipped, true);
  assert.equal(clock.lastAt, 0);
  assert.equal(clock.hash, null);
});
