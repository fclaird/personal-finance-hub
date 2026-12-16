import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";

import Database from "better-sqlite3";

import { drawingBarIndex } from "@/lib/charts/drawingAlign";
import { listPhoneDrawings, readDrawingDocument, writeDrawingDocument } from "@/lib/charts/drawingStore";
import type { Drawing, DrawingDocument } from "@/lib/charts/drawings";
import { zonedUtcSeconds } from "@/lib/charts/bars";
import { defaultChartPrefs } from "@/lib/charts/chartPrefs";
import { writeStoredChartPrefs } from "@/lib/charts/chartPrefsStore";
import { DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";
import { addWatchlistSymbol } from "@/lib/charts/watchlistStore";
import { decodeBundle, encodeBundle } from "@/lib/phoneCharts/bundle";
import { phoneContentHash } from "@/lib/phoneCharts/cadence";
import { drawingsForSymbol } from "@/lib/phoneCharts/drawings";
import { handlePhoneApi, type PhoneKv } from "@/lib/phoneCharts/handler";
import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import { buildPhonePush } from "@/lib/phoneCharts/push";
import type { PhonePush } from "@/lib/phoneCharts/protocol";

const trend: Drawing = {
  id: "trend-1",
  type: "trend",
  a: { time: "2024-01-02", price: 180 },
  b: { time: "2024-01-04", price: 210 },
  extend: "right",
  color: "#E4E4E7",
  width: 2,
  dash: "solid",
};

const strike: Drawing = {
  id: "strike-1",
  type: "hline",
  a: { time: "2024-01-03", price: 250 },
  color: "#F23645",
  width: 2,
  dash: "dashed",
};

function document(drawings: Drawing[]): DrawingDocument {
  return { version: 1, locked: false, hidden: false, drawings };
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

function shell(): PhonePush {
  return {
    snapshot: {
      asOf: "2026-12-09T15:00:00.000Z",
      book: [{ symbol: "TSLA", bucket: ">15%", lines: [] }],
      watchlist: ["AMD"],
    },
    candles: {
      TSLA: {
        "1d": {
          asOf: "2026-12-09T15:00:00.000Z",
          bars: [
            { time: "2024-01-02", open: 10, high: 11, low: 9, close: 10, volume: 1 },
            { time: "2024-01-03", open: 10, high: 12, low: 9, close: 11, volume: 1 },
            { time: "2024-01-04", open: 11, high: 13, low: 10, close: 12, volume: 1 },
          ],
        },
      },
    },
    drawings: { TSLA: [trend], AMD: [strike] },
  };
}

describe("drawing store round trip", () => {
  it("saves a trend and a horizontal line and lists them for the phone symbols", () => {
    const db = new Database(":memory:");
    db.exec(`CREATE TABLE chart_drawings (symbol TEXT PRIMARY KEY, document_json TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    writeDrawingDocument(db, "TSLA", document([trend, strike]));
    writeDrawingDocument(db, "AMD", document([strike]));
    writeDrawingDocument(db, "F", document([]));
    const loaded = readDrawingDocument(db, "TSLA");
    assert.equal(loaded.drawings.length, 2);
    assert.equal(loaded.drawings[0]?.type, "trend");
    assert.equal(loaded.drawings[0]?.type === "trend" ? loaded.drawings[0].extend : null, "right");
    assert.equal(loaded.drawings[1]?.type, "hline");
    assert.equal(loaded.drawings[1]?.type === "hline" ? loaded.drawings[1].a.price : null, 250);
    const listed = listPhoneDrawings(db, ["amd", "TSLA", "F"]);
    assert.deepEqual(Object.keys(listed), ["AMD", "TSLA"]);
    assert.equal(listed.TSLA?.length, 2);
    assert.equal(listed.F, undefined);
  });
});

describe("phone bundle drawings", () => {
  it("includes drawings for the watchlist symbol, keeps them in the gzip bundle, and leaves other tickers out", async () => {
    const db = new Database(":memory:");
    db.exec(fs.readFileSync("src/db/schema.sql", "utf8"));
    writeDrawingDocument(db, "TSLA", document([trend, strike]));
    writeDrawingDocument(db, "AMD", document([strike]));
    addWatchlistSymbol(db, "TSLA");
    const settings = {
      ...DEFAULT_INDICATORS,
      maVisible: true,
      ma: DEFAULT_INDICATORS.ma.map((line, index) => (index === 0 ? { ...line, period: 21, type: "ema" as const } : line)),
    };
    writeStoredChartPrefs(db, { ...defaultChartPrefs(), indicators: settings });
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
    assert.equal(push.drawings?.TSLA?.length, 2);
    assert.equal(push.drawings?.AMD, undefined);
    assert.equal(push.ma?.lines[0]?.period, 21);
    assert.equal(push.ma?.lines[0]?.type, "ema");

    const encoded = await encodeBundle(push);
    const decoded = await decodeBundle(encoded);
    assert.equal(decoded.drawings?.TSLA?.[0]?.id, "trend-1");
    assert.equal(decoded.drawings?.TSLA?.[1]?.type, "hline");
    assert.equal(decoded.ma?.lines[0]?.period, 21);

    const bare = await encodeBundle({ ...push, drawings: {}, ma: undefined });
    const delta = encoded.length - bare.length;
    assert.ok(delta > 0 && delta < 2500, `drawing bundle grew by ${delta} bytes`);
  });
});

describe("phone drawing parser", () => {
  it("keeps each symbol's lines and places a daily anchor on the daily bar and the intraday session", () => {
    const parsed = parsePhonePush({
      ...shell(),
      drawings: {
        tsla: [trend, { ...strike, color: "red" }],
        NVDA: [strike],
      },
    });
    assert.ok(parsed);
    const tsla = drawingsForSymbol(parsed.drawings, "TSLA");
    assert.equal(tsla.length, 1);
    assert.equal(tsla[0]?.id, "trend-1");
    assert.equal(drawingsForSymbol(parsed.drawings, "NVDA")[0]?.id, "strike-1");
    assert.equal(drawingsForSymbol(parsed.drawings, "AMD").length, 0);

    const daily = [
      { time: "2024-01-02" },
      { time: "2024-01-03" },
      { time: "2024-01-04" },
    ];
    assert.equal(drawingBarIndex(trend.a.time, daily), 0);
    assert.equal(drawingBarIndex(trend.b.time, daily), 2);
    const afternoon = zonedUtcSeconds(2024, 1, 3, 14, 0);
    assert.equal(drawingBarIndex(afternoon, daily), 1);

    const intraday = [
      { time: zonedUtcSeconds(2024, 1, 2, 9, 30) },
      { time: zonedUtcSeconds(2024, 1, 2, 9, 35) },
      { time: zonedUtcSeconds(2024, 1, 3, 9, 30) },
    ];
    assert.equal(drawingBarIndex("2024-01-02", intraday), 0);
    assert.equal(drawingBarIndex("2024-01-03", intraday), 2);
    const during = drawingBarIndex(zonedUtcSeconds(2024, 1, 2, 9, 32), intraday);
    assert.ok(during != null && during > 0 && during < 1);
  });

  it("serves the parsed lines for the matching symbol from the snapshot", async () => {
    const kv = memoryKv();
    const headers = { authorization: "Bearer test-token", "content-type": "application/json" };
    const stored = await handlePhoneApi(
      new Request("https://charts.pages.dev/api/push", { method: "POST", headers, body: JSON.stringify(shell()) }),
      { PHONE: kv, PHONE_CHARTS_TOKEN: "test-token" },
    );
    assert.equal(stored.status, 200);
    const body = await (await handlePhoneApi(new Request("https://charts.pages.dev/api/snapshot"), { PHONE: kv, PHONE_CHARTS_TOKEN: "test-token" })).json();
    assert.equal(drawingsForSymbol(body.drawings, "TSLA")[0]?.type, "trend");
    assert.equal(drawingsForSymbol(body.drawings, "AMD")[0]?.type, "hline");
    assert.equal(drawingsForSymbol(body.drawings, "F").length, 0);
  });
});

describe("phone drawing hash", () => {
  it("stays the same when the drawing set is unchanged and changes when a price moves", () => {
    const first = shell();
    const same = {
      ...shell(),
      snapshot: { ...shell().snapshot, asOf: "2026-12-09T18:00:00.000Z" },
      drawings: { AMD: [strike], TSLA: [{ ...trend }] },
    };
    assert.equal(phoneContentHash(first), phoneContentHash(same));
    const moved: PhonePush = {
      ...first,
      drawings: { TSLA: [{ ...trend, a: { ...trend.a, price: 181 } }], AMD: [strike] },
    };
    assert.notEqual(phoneContentHash(first), phoneContentHash(moved));
    const without = phoneContentHash({ ...first, drawings: {} });
    assert.notEqual(phoneContentHash(first), without);
    assert.equal(without, phoneContentHash({ ...first, drawings: undefined }));
    const ribbon = {
      visible: true,
      lines: [{ period: 21, type: "ema" as const, basis: "day" as const, color: "#ffffff", width: 2 as const, visible: true }],
    };
    const withRibbon = phoneContentHash({ ...first, ma: ribbon });
    assert.equal(withRibbon, phoneContentHash({ ...same, ma: { ...ribbon, lines: [{ ...ribbon.lines[0]!, color: "#FFFFFF" }] } }));
    assert.notEqual(withRibbon, phoneContentHash({ ...first, ma: { ...ribbon, lines: [{ ...ribbon.lines[0]!, period: 22 }] } }));
  });
});
