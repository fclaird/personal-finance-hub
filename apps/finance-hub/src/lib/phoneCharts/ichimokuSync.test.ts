import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";

import Database from "better-sqlite3";

import { defaultChartPrefs } from "@/lib/charts/chartPrefs";
import { writeStoredChartPrefs } from "@/lib/charts/chartPrefsStore";
import { DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";
import { phoneContentHash } from "@/lib/phoneCharts/cadence";
import { decodeBundle, encodeBundle } from "@/lib/phoneCharts/bundle";
import { handlePhoneApi, type PhoneKv } from "@/lib/phoneCharts/handler";
import { parsePhoneIchimoku, resolvePhoneIchimoku, toPhoneIchimoku } from "@/lib/phoneCharts/ichimoku";
import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import { buildPhonePush } from "@/lib/phoneCharts/push";
import type { PhonePush } from "@/lib/phoneCharts/protocol";

function shell(): PhonePush {
  return {
    snapshot: {
      asOf: "2026-12-09T15:00:00.000Z",
      book: [{ symbol: "TSLA", bucket: ">15%", lines: [] }],
      watchlist: ["AMD"],
    },
    candles: {},
  };
}

function memoryKv(): PhoneKv {
  const map = new Map<string, string>();
  return {
    get: async (key) => map.get(key) ?? null,
    put: async (key, value) => {
      map.set(key, value);
    },
  };
}

describe("phone Ichimoku prefs", () => {
  it("copies the desktop Ichimoku block and fills defaults for a partial save", () => {
    const copied = toPhoneIchimoku({
      ...DEFAULT_INDICATORS,
      ichimoku: { ...DEFAULT_INDICATORS.ichimoku, conversion: 12, laggingVisible: false, conversionColor: "#112233" },
    });
    assert.equal(copied.conversion, 12);
    assert.equal(copied.laggingVisible, false);
    assert.equal(copied.displacement, 26);
    const partial = resolvePhoneIchimoku({ conversion: 11, cloudVisible: false });
    assert.equal(partial.conversion, 11);
    assert.equal(partial.cloudVisible, false);
    assert.equal(partial.base, DEFAULT_INDICATORS.ichimoku.base);
    assert.equal(partial.spanAColor, DEFAULT_INDICATORS.ichimoku.spanAColor);
    assert.equal(parsePhoneIchimoku(undefined), null);
    assert.equal(resolvePhoneIchimoku(null).displacement, 26);
  });

  it("keeps older bundles without ichimoku and round-trips a synced block", () => {
    const legacy = parsePhonePush(shell());
    assert.equal(legacy?.ichimoku, undefined);
    const ichimoku = toPhoneIchimoku({
      ...DEFAULT_INDICATORS,
      ichimoku: { ...DEFAULT_INDICATORS.ichimoku, span: 60, spanBVisible: false },
    });
    const parsed = parsePhonePush({ ...shell(), ichimoku });
    assert.equal(parsed?.ichimoku?.span, 60);
    assert.equal(parsed?.ichimoku?.spanBVisible, false);
    assert.equal(parsed?.ichimoku?.conversion, 9);
  });

  it("changes the content hash when Ichimoku settings change and ignores color case", () => {
    const first = shell();
    const ichimoku = toPhoneIchimoku(DEFAULT_INDICATORS);
    const withIchi = phoneContentHash({ ...first, ichimoku });
    assert.equal(
      withIchi,
      phoneContentHash({ ...first, ichimoku: { ...ichimoku, conversionColor: ichimoku.conversionColor.toLowerCase() } }),
    );
    assert.notEqual(withIchi, phoneContentHash({ ...first, ichimoku: { ...ichimoku, displacement: 22 } }));
    assert.equal(phoneContentHash(first), phoneContentHash({ ...first, ichimoku: undefined }));
  });
});

describe("phone Ichimoku push", () => {
  it("includes stored desktop Ichimoku settings in the bundle and snapshot", async () => {
    const db = new Database(":memory:");
    db.exec(fs.readFileSync("src/db/schema.sql", "utf8"));
    writeStoredChartPrefs(db, {
      ...defaultChartPrefs(),
      indicators: {
        ...DEFAULT_INDICATORS,
        ichimoku: { ...DEFAULT_INDICATORS.ichimoku, conversion: 8, visible: false, cloudVisible: false },
      },
    });
    const push = await buildPhonePush(
      db,
      { flavor: "main", dataMode: "auto", asOf: "2026-12-09T15:00:00.000Z" },
      {
        fetchQuotes: async () => ({}),
        source: {
          fetchSchwab: async () => [],
          fetchYahoo: async () => ({
            candles: [],
            meta: {
              name: null,
              exchange: null,
              currency: null,
              marketState: null,
              previousClose: null,
              postMarket: null,
              preMarket: null,
              timezone: null,
            },
          }),
        },
      },
    );
    assert.equal(push.ichimoku?.conversion, 8);
    assert.equal(push.ichimoku?.visible, false);
    assert.equal(push.ichimoku?.cloudVisible, false);
    const decoded = await decodeBundle(await encodeBundle(push));
    assert.equal(decoded.ichimoku?.conversion, 8);

    const kv = memoryKv();
    const headers = { authorization: "Bearer test-token", "content-type": "application/json" };
    const stored = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", {
        method: "POST",
        headers,
        body: JSON.stringify({ ...shell(), ichimoku: push.ichimoku }),
      }),
      { PHONE: kv, PHONE_CHARTS_TOKEN: "test-token" },
    );
    assert.equal(stored.status, 200);
    const snapshot = await (await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), { PHONE: kv })).json();
    assert.equal(snapshot.ichimoku.conversion, 8);
    assert.equal(snapshot.ichimoku.visible, false);

    const legacy = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", {
        method: "POST",
        headers,
        body: JSON.stringify(shell()),
      }),
      { PHONE: kv, PHONE_CHARTS_TOKEN: "test-token" },
    );
    assert.equal(legacy.status, 200);
    const bare = await (await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), { PHONE: kv })).json();
    assert.equal(bare.ichimoku, undefined);
  });
});
