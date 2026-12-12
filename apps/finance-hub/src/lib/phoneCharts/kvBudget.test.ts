import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { handlePhoneApi, type PhoneKv } from "@/lib/phoneCharts/handler";
import { decidePhonePush, type PushClock } from "@/lib/phoneCharts/cadence";
import { isUsEquityRegularSessionOpen } from "@/lib/market/usEquitySession";

const TOKEN = "test-token";

/** Wednesday 9 Dec 2026, midnight New York (EST). */
const START = Date.parse("2026-12-09T05:00:00.000Z");
const TICKS = 24 * 60;
const TICK_MS = 60_000;
/** Phone opens, in minutes from midnight ET. */
const PHONE_OPENS = new Set([10 * 60, 11 * 60 + 30, 13 * 60, 14 * 60 + 30, 15 * 60 + 30, 21 * 60]);

function countingKv(): PhoneKv & { ops: { read: number; write: number; delete: number; list: number } } {
  const map = new Map<string, string>();
  const ops = { read: 0, write: 0, delete: 0, list: 0 };
  return {
    ops,
    get: async (key) => {
      ops.read += 1;
      return map.get(key) ?? null;
    },
    put: async (key, value) => {
      ops.write += 1;
      map.set(key, value);
    },
  };
}

describe("phone KV free tier", () => {
  it("stays under 200 writes, deletes, and lists and under 20k reads across a day of scheduler ticks", async () => {
    const kv = countingKv();
    const env = { PHONE: kv, PHONE_CHARTS_TOKEN: TOKEN };
    const headers = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
    let clock: PushClock = { lastAt: 0, hash: null };
    let holdingsJobs = 0;

    for (let i = 0; i < TICKS; i++) {
      const now = START + i * TICK_MS;
      const rth = isUsEquityRegularSessionOpen(new Date(now));
      if (i % 10 === 0) holdingsJobs += 1;

      if (PHONE_OPENS.has(i)) {
        const posted = await handlePhoneApi(new Request("https://charts.pages.dev/api/sync-request", { method: "POST" }), env, {
          now: () => now,
        });
        assert.equal((await posted.json()).accepted, true);
      }

      const seen = await handlePhoneApi(
        new Request("https://charts.pages.dev/api/push/sync-request", { headers: { authorization: `Bearer ${TOKEN}` } }),
        env,
      );
      const body = (await seen.json()) as { requestedAt: string | null };
      let force = false;
      if (body.requestedAt) {
        const cleared = await handlePhoneApi(
          new Request("https://charts.pages.dev/api/push/sync-request", { method: "DELETE", headers: { authorization: `Bearer ${TOKEN}` } }),
          env,
        );
        assert.equal(cleared.status, 200);
        force = true;
      }

      const hash = rth ? `rth-${i}` : "overnight";
      const decision = decidePhonePush({ now, rth, hash, clock, force });
      if (!decision.push) continue;
      const pushed = await handlePhoneApi(
        new Request("https://charts.pages.dev/api/push", {
          method: "POST",
          headers,
          body: JSON.stringify({
            snapshot: { asOf: new Date(now).toISOString(), book: [{ symbol: "PLTR", bucket: ">15%", lines: [] }], watchlist: ["AMD"] },
            candles: {
              PLTR: {
                "1d": {
                  asOf: new Date(now).toISOString(),
                  bars: [{ time: "2026-12-09", open: 1, high: 2, low: 1, close: 1 + (i % 7), volume: 10 }],
                },
              },
            },
          }),
        }),
        env,
      );
      assert.equal(pushed.status, 200);
      clock = { lastAt: now, hash };
    }

    const changes = kv.ops.write + kv.ops.delete + kv.ops.list;
    assert.equal(holdingsJobs, 144);
    assert.ok(kv.ops.read >= TICKS, `reads ${kv.ops.read}`);
    assert.ok(kv.ops.read < 20_000, `reads ${kv.ops.read}`);
    assert.equal(kv.ops.delete, 0);
    assert.equal(kv.ops.list, 0);
    assert.ok(changes < 200, `writes+deletes+lists ${changes} (writes ${kv.ops.write})`);
    assert.equal(kv.ops.write > 0, true);
  });
});
