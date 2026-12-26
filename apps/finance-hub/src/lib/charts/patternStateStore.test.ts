import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { cupHandleFixture, doubleFixture } from "@/lib/charts/patternFixtures";
import { detectChartPatterns, PATTERN_DETECTOR_VERSION, type ChartPattern } from "@/lib/charts/patterns";
import {
  applyPatternAlertAction,
  cachedPatternStateIsCurrent,
  ensureChartPatternSchema,
  lastBarTimeOf,
  listValidBookPatternAlerts,
  scanChartPatterns,
  todayEt,
} from "@/lib/charts/patternStateStore";
import type { ChartCandle } from "@/lib/charts/types";

function memoryDb(): Database.Database {
  const db = new Database(":memory:");
  ensureChartPatternSchema(db);
  return db;
}

function stubPattern(partial: Partial<ChartPattern> = {}): ChartPattern {
  return {
    id: "cup-handle:10:80",
    kind: "cup-handle",
    status: "forming",
    score: 0.86,
    confidence: "high",
    interval: "1d",
    pivots: [],
    contour: [],
    neckline: { start: { time: "2024-01-01", price: 100 }, end: { time: "2024-02-01", price: 100 }, slope: 0 },
    breakout: 100,
    invalidation: 92,
    target: 122,
    targetPct: 22,
    targetReached: false,
    targetReachedTime: null,
    invalidatedAfter: false,
    invalidatedTime: null,
    freshSignal: false,
    barsSinceTrigger: null,
    volumeNote: "Volume dry-up",
    startIndex: 10,
    endIndex: 80,
    startTime: "2024-01-01",
    endTime: "2024-02-01",
    volatilityScale: 1.2,
    atrPct: 0.03,
    ...partial,
  };
}

describe("incremental chart pattern cache", () => {
  it("returns cached patterns when last_bar_time is unchanged and recomputes on a new bar", () => {
    const db = memoryDb();
    const bars = cupHandleFixture();
    let detects = 0;
    const detect = (candles: readonly ChartCandle[], interval: "1d" | "1wk") => {
      detects += 1;
      return detectChartPatterns(candles, interval);
    };
    const first = scanChartPatterns(db, "TSLA", "1d", bars, { detect });
    assert.equal(first.cached, false);
    assert.equal(detects, 1);
    const second = scanChartPatterns(db, "TSLA", "1d", bars, { detect });
    assert.equal(second.cached, true);
    assert.equal(detects, 1);
    assert.equal(second.patterns[0]?.kind, first.patterns[0]?.kind);

    const next = bars.concat({
      time: "2024-12-31",
      open: 98,
      high: 99,
      low: 97,
      close: 98.2,
      volume: 700_000,
    });
    const third = scanChartPatterns(db, "TSLA", "1d", next, { detect });
    assert.equal(third.cached, false);
    assert.equal(detects, 2);
  });

  it("rescans stale pre-volatility cache rows that omit volatilityScale and atrPct", () => {
    const db = memoryDb();
    const bars = cupHandleFixture();
    const lastBarTime = lastBarTimeOf(bars);
    assert.ok(lastBarTime);
    const stale = stubPattern({ volatilityScale: undefined, atrPct: undefined });
    const staleJson = JSON.stringify([
      {
        ...stale,
        volatilityScale: undefined,
        atrPct: undefined,
      },
    ]);
    db.prepare(
      `INSERT INTO chart_pattern_state (symbol, interval, last_bar_time, patterns_json, updated_at, detector_version)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run("PLTR", "1d", lastBarTime, staleJson, "2026-12-01T00:00:00.000Z", null);
    assert.equal(cachedPatternStateIsCurrent({ detector_version: null, patterns_json: staleJson }), false);

    let detects = 0;
    const detect = (candles: readonly ChartCandle[], interval: "1d" | "1wk") => {
      detects += 1;
      return detectChartPatterns(candles, interval);
    };
    const rescanned = scanChartPatterns(db, "PLTR", "1d", bars, { detect });
    assert.equal(rescanned.cached, false);
    assert.equal(detects, 1);
    assert.ok((rescanned.patterns[0]?.volatilityScale ?? 0) >= 1);
    assert.ok((rescanned.patterns[0]?.atrPct ?? 0) > 0);

    const row = db
      .prepare(`SELECT detector_version, patterns_json FROM chart_pattern_state WHERE symbol = ? AND interval = ?`)
      .get("PLTR", "1d") as { detector_version: number; patterns_json: string };
    assert.equal(row.detector_version, PATTERN_DETECTOR_VERSION);
    assert.equal(cachedPatternStateIsCurrent(row), true);

    const cached = scanChartPatterns(db, "PLTR", "1d", bars, { detect });
    assert.equal(cached.cached, true);
    assert.equal(detects, 1);
    assert.ok((cached.patterns[0]?.volatilityScale ?? 0) >= 1);
    assert.ok((cached.patterns[0]?.atrPct ?? 0) > 0);
  });
});

describe("daily re-upping book alerts", () => {
  it("hides a dismiss-today alert until the next ET day, and keeps confirm-close shut", () => {
    const db = memoryDb();
    const bars = cupHandleFixture();
    scanChartPatterns(db, "TSLA", "1d", bars, {
      detect: () => [stubPattern()],
      now: new Date("2026-12-24T18:00:00.000Z"),
    });
    const today = "2026-12-24";
    const live = listValidBookPatternAlerts(db, { today, symbols: ["TSLA"] });
    assert.equal(live.length, 1);
    const id = live[0]!.patternId;
    applyPatternAlertAction(db, id, "dismiss-today", { today });
    assert.equal(listValidBookPatternAlerts(db, { today, symbols: ["TSLA"] }).length, 0);
    assert.equal(listValidBookPatternAlerts(db, { today: "2026-12-25", symbols: ["TSLA"] }).length, 1);

    applyPatternAlertAction(db, id, "confirm-close", { nowIso: "2026-12-25T15:00:00.000Z" });
    assert.equal(listValidBookPatternAlerts(db, { today: "2026-12-26", symbols: ["TSLA"] }).length, 0);
  });

  it("stops re-upping after invalidation or a reached target", () => {
    const db = memoryDb();
    scanChartPatterns(db, "NVDA", "1d", cupHandleFixture(), {
      detect: () => [stubPattern({ id: "cup-handle:1:2" })],
    });
    assert.equal(listValidBookPatternAlerts(db, { today: todayEt(), symbols: ["NVDA"] }).length, 1);
    scanChartPatterns(db, "NVDA", "1d", cupHandleFixture().concat(doubleFixture().slice(-1)), {
      detect: () => [stubPattern({ id: "cup-handle:1:2", invalidatedAfter: true, status: "forming" })],
    });
    assert.equal(listValidBookPatternAlerts(db, { today: "2026-12-26", symbols: ["NVDA"] }).length, 0);

    scanChartPatterns(db, "AMD", "1d", cupHandleFixture(), {
      detect: () => [stubPattern({ id: "cup-handle:3:4" })],
    });
    scanChartPatterns(
      db,
      "AMD",
      "1d",
      cupHandleFixture().concat({ time: "2025-01-02", open: 130, high: 131, low: 129, close: 130, volume: 1 }),
      { detect: () => [stubPattern({ id: "cup-handle:3:4", targetReached: true, status: "triggered" })] },
    );
    assert.equal(listValidBookPatternAlerts(db, { today: "2026-12-26", symbols: ["AMD"] }).length, 0);
  });
});
