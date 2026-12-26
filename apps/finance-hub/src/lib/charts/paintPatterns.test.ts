import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { patternFutureProjection } from "@/app/components/tvchart/paintPatterns";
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
