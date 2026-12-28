import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PATTERN_CALLOUT_BOTTOM_RESERVE,
  PATTERN_CALLOUT_TOP_RESERVE,
  clampCalloutBoxes,
  dedupeCalloutSpecs,
  formationDurationLabel,
  layoutPatternCallouts,
  measureCalloutBox,
  patternCalloutSpecs,
  patternFutureProjection,
} from "@/app/components/tvchart/paintPatterns";
import type { Projector } from "@/app/components/tvchart/paintOverlay";
import type { ChartPattern } from "@/lib/charts/patterns";

function stub(status: ChartPattern["status"], extra: Partial<ChartPattern> = {}): ChartPattern {
  return {
    id: "cup-handle:1:2",
    kind: "cup-handle",
    status,
    score: 0.86,
    confidence: "high",
    interval: "1d",
    pivots: [],
    contour: [],
    neckline: { start: { time: "2024-01-01", price: 100 }, end: { time: "2024-03-01", price: 100 }, slope: 0 },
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
    volumeNote: null,
    startIndex: 1,
    endIndex: 40,
    startTime: "2024-01-01",
    endTime: "2024-03-01",
    ...extra,
  };
}

describe("pattern future projections", () => {
  it("draws a confirmation path and invalidation rail into future bars for live setups", () => {
    const forming = patternFutureProjection(stub("forming"), "2024-03-01", 97.4, "1d");
    assert.ok(forming);
    assert.equal(forming!.confirm[0]?.price, 97.4);
    assert.equal(forming!.confirm[forming!.confirm.length - 1]?.price, 122);
    assert.equal(forming!.invalidation.price, 92);
    assert.notEqual(forming!.confirm[forming!.confirm.length - 1]?.time, "2024-03-01");

    const developing = patternFutureProjection(stub("developing"), "2024-03-01", 96.1, "1d");
    assert.ok(developing);
    const triggered = patternFutureProjection(stub("triggered"), "2024-03-01", 103, "1d");
    assert.ok(triggered);
    assert.equal(triggered!.confirm[triggered!.confirm.length - 1]?.price, 122);
  });

  it("skips historical setups so projections stay off finished patterns", () => {
    assert.equal(patternFutureProjection(stub("triggered", { targetReached: true }), "2024-03-01", 122, "1d"), null);
    assert.equal(patternFutureProjection(stub("forming", { invalidatedAfter: true }), "2024-03-01", 90, "1d"), null);
  });
});

describe("Danny-style shared drawing helpers", () => {
  it("builds gold callout specs for a double bottom and clamps colliding boxes", () => {
    const pattern = stub("forming", {
      kind: "double-bottom",
      pivots: [
        { index: 10, time: "2024-01-10", price: 88, kind: "low" },
        { index: 22, time: "2024-01-22", price: 100, kind: "high" },
        { index: 34, time: "2024-02-03", price: 88.4, kind: "low" },
      ],
    });
    const specs = patternCalloutSpecs(pattern);
    assert.deepEqual(
      specs.map((spec) => spec.lines[0]),
      ["Extreme 1", "Peak / Neckline", "Extreme 2"],
    );
    assert.match(specs[1]!.lines.join(" "), /Depth /);
    const size = measureCalloutBox(specs[0]!.lines);
    const clamped = clampCalloutBoxes(
      [
        { x: -20, y: -10, width: size.width, height: size.height, lines: specs[0]!.lines },
        { x: -16, y: -8, width: size.width, height: size.height, lines: specs[1]!.lines },
      ],
      { width: 320, height: 240 },
    );
    assert.ok(clamped[0]!.x >= 6 && clamped[0]!.y >= 6);
    assert.ok(clamped[1]!.y >= clamped[0]!.y + clamped[0]!.height || clamped[1]!.x !== clamped[0]!.x);
  });

  it("labels formation duration from the detected span", () => {
    assert.match(formationDurationLabel(stub("forming")), /Formation: ~\d+ wk · 2024-01-01 – 2024-03-01/);
  });

  it("dedupes stacked pivot callouts that share the same time and price", () => {
    const pattern = stub("forming", {
      kind: "ascending-triangle",
      pivots: [
        { index: 10, time: "2026-06-25", price: 106.37, kind: "low" },
        { index: 18, time: "2026-07-10", price: 140, kind: "high" },
        { index: 28, time: "2026-08-04", price: 118, kind: "low" },
        { index: 36, time: "2026-08-20", price: 139.5, kind: "high" },
      ],
    });
    const specs = patternCalloutSpecs(pattern);
    const support = specs.filter((spec) => spec.time === "2026-06-25" && spec.price === 106.37);
    assert.equal(support.length, 1);
    assert.match(support[0]!.lines[0]!, /T1/);
    assert.match(support[0]!.lines[0]!, /support/i);
    const merged = dedupeCalloutSpecs([
      { time: "2026-06-25", price: 106.37, lines: ["First support", "2026-06-25  $106.37"] },
      { time: "2026-06-25", price: 106.37, lines: ["T1", "2026-06-25  $106.37"] },
    ]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]!.lines[0], "T1 · First support");
  });

  it("keeps callout boxes out of the top readout and bottom duration reserves", () => {
    const size = measureCalloutBox(["First support", "2026-06-25  $106.37"]);
    const clamped = clampCalloutBoxes(
      [
        { x: 12, y: 4, width: size.width, height: size.height, lines: ["First support"] },
        { x: 16, y: 220, width: size.width, height: size.height, lines: ["T1"] },
      ],
      { width: 320, height: 240 },
      { topReserve: PATTERN_CALLOUT_TOP_RESERVE, bottomReserve: PATTERN_CALLOUT_BOTTOM_RESERVE },
    );
    assert.equal(clamped.length, 2);
    for (const box of clamped) {
      assert.ok(box.y >= PATTERN_CALLOUT_TOP_RESERVE);
      assert.ok(box.y + box.height <= 240 - PATTERN_CALLOUT_BOTTOM_RESERVE);
    }
    assert.equal(
      clamped[0]!.x < clamped[1]!.x + clamped[1]!.width &&
        clamped[0]!.x + clamped[0]!.width > clamped[1]!.x &&
        clamped[0]!.y < clamped[1]!.y + clamped[1]!.height &&
        clamped[0]!.y + clamped[0]!.height > clamped[1]!.y,
      false,
    );
  });

  it("hides gold callout boxes when bubbles are off and still labels the duration bracket", () => {
    const pattern = stub("forming", {
      kind: "double-bottom",
      pivots: [
        { index: 10, time: "2024-01-10", price: 88, kind: "low" },
        { index: 22, time: "2024-01-22", price: 100, kind: "high" },
        { index: 34, time: "2024-02-03", price: 88.4, kind: "low" },
      ],
    });
    const projector: Projector = {
      width: 400,
      height: 240,
      plotWidth: 360,
      x: () => 80,
      y: () => 120,
    };
    assert.equal(layoutPatternCallouts(pattern, projector, false).length, 0);
    assert.ok(layoutPatternCallouts(pattern, projector, true).length > 0);
    assert.match(formationDurationLabel(pattern), /Formation:/);
  });

  it("builds four Cup & Handle callouts with depth, pullback, and the stored duration label", () => {
    const pattern = stub("forming", {
      pivots: [
        { index: 10, time: "2025-09-15", price: 86.65, kind: "high" },
        { index: 40, time: "2026-02-23", price: 40.16, kind: "low" },
        { index: 70, time: "2026-10-26", price: 85.9, kind: "high" },
        { index: 78, time: "2026-11-16", price: 74.15, kind: "low" },
      ],
      cupHandle: {
        leftRim: { time: "2025-09-18", price: 86.65 },
        cupLow: { time: "2026-02-25", price: 40.16, depthPct: 0.537 },
        rightRim: { time: "2026-10-26", price: 85.9 },
        handleLow: { time: "2026-11-20", price: 74.15, pullbackPct: 0.137 },
        baseDuration: {
          months: 15,
          start: "2025-09-18",
          end: "2026-12-24",
          label: "Base forming: ~15 months · Sep 18, 2025 – Dec 24, 2026",
        },
        notes: ["Cup depth 53.7% is stretched versus a textbook 12–35% base."],
      },
    });
    const specs = patternCalloutSpecs(pattern);
    assert.deepEqual(
      specs.map((spec) => spec.lines[0]),
      ["Left rim", "Cup low", "Right rim", "Handle low"],
    );
    assert.match(specs[0]!.lines.join(" "), /2025-09-18/);
    assert.match(specs[1]!.lines.join(" "), /53\.7%/);
    assert.match(specs[3]!.lines.join(" "), /13\.7%/);
    assert.match(formationDurationLabel(pattern), /Base forming: ~15 months/);
  });

  it("hides Cup & Handle callout boxes when bubbles are off", () => {
    const pattern = stub("forming", {
      pivots: [
        { index: 10, time: "2025-09-15", price: 86.65, kind: "high" },
        { index: 40, time: "2026-02-23", price: 40.16, kind: "low" },
        { index: 70, time: "2026-10-26", price: 85.9, kind: "high" },
        { index: 78, time: "2026-11-16", price: 74.15, kind: "low" },
      ],
    });
    const projector: Projector = {
      width: 720,
      height: 480,
      plotWidth: 680,
      x: (time) => {
        const order = ["2025-09-15", "2026-02-23", "2026-10-26", "2026-11-16"];
        const idx = order.indexOf(String(time));
        return idx < 0 ? 40 : 50 + idx * 140;
      },
      y: (price) => 420 - price,
    };
    assert.equal(layoutPatternCallouts(pattern, projector, false).length, 0);
    assert.equal(layoutPatternCallouts(pattern, projector, true).length, 4);
    assert.match(formationDurationLabel(pattern), /Formation:/);
  });
});
