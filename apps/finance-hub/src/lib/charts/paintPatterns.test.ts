import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { layoutCupHandleCallouts, patternFutureProjection } from "@/app/components/tvchart/paintPatterns";
import type { ChartPattern } from "@/lib/charts/patterns";
import type { Projector } from "@/app/components/tvchart/paintOverlay";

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

describe("cup and handle callouts", () => {
  it("places four gold callout boxes inside the chart stage", () => {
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
    const projector: Projector = {
      width: 900,
      height: 520,
      plotWidth: 820,
      x: (time) => {
        const order = ["2025-09-15", "2026-02-23", "2026-10-26", "2026-11-16"];
        const idx = order.indexOf(String(time));
        return idx < 0 ? 40 : 80 + idx * 160;
      },
      y: (price) => 480 - price * 3.2,
    };
    const boxes = layoutCupHandleCallouts(pattern, projector);
    assert.equal(boxes.length, 4);
    assert.deepEqual(
      boxes.map((box) => box.title),
      ["Left rim", "Cup low", "Right rim", "Handle low"],
    );
    assert.match(boxes[0]!.detail, /Sep 18, 2025/);
    assert.match(boxes[1]!.detail, /53\.7%/);
    assert.match(boxes[3]!.detail, /13\.7%/);
    for (const box of boxes) {
      assert.ok(box.x >= 8);
      assert.ok(box.x + box.width <= 820);
      assert.ok(box.y >= 8);
      assert.ok(box.y + box.height <= 520 - 20);
    }
  });
});
