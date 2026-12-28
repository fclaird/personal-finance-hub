import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clampCalloutBoxes,
  formationDurationLabel,
  measureCalloutBox,
  patternCalloutSpecs,
  patternFutureProjection,
} from "@/app/components/tvchart/paintPatterns";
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
});
