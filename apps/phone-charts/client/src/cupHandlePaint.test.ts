import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { layoutCupHandleCallouts } from "../../../finance-hub/src/app/components/tvchart/paintPatterns";
import { patternHelpCard } from "../../../finance-hub/src/lib/charts/patternHelp";
import type { ChartPattern } from "../../../finance-hub/src/lib/charts/patterns";
import type { Projector } from "../../../finance-hub/src/app/components/tvchart/paintOverlay";

function pltrCup(): ChartPattern {
  return {
    id: "cup-handle:1:2",
    kind: "cup-handle",
    status: "forming",
    score: 0.86,
    confidence: "high",
    interval: "1wk",
    pivots: [
      { index: 10, time: "2025-11-03", price: 207.52, kind: "high" },
      { index: 40, time: "2026-06-22", price: 106.37, kind: "low" },
      { index: 70, time: "2026-10-12", price: 212.94, kind: "high" },
      { index: 78, time: "2026-11-16", price: 142.28, kind: "low" },
    ],
    contour: [],
    neckline: { start: { time: "2025-11-03", price: 212.94 }, end: { time: "2026-12-21", price: 212.94 }, slope: 0 },
    breakout: 212.94,
    invalidation: 142.28,
    target: 319.51,
    targetPct: 50,
    targetReached: false,
    targetReachedTime: null,
    invalidatedAfter: false,
    invalidatedTime: null,
    freshSignal: false,
    barsSinceTrigger: null,
    volumeNote: "Volume dry-up",
    startIndex: 10,
    endIndex: 90,
    startTime: "2025-11-03",
    endTime: "2026-12-21",
    cupHandle: {
      leftRim: { time: "2025-11-03", price: 207.52 },
      cupLow: { time: "2026-06-25", price: 106.37, depthPct: 0.487 },
      rightRim: { time: "2026-10-12", price: 212.94 },
      handleLow: { time: "2026-11-20", price: 142.28, pullbackPct: 0.332 },
      baseDuration: {
        months: 14,
        start: "2025-11-03",
        end: "2026-12-24",
        label: "Base forming: ~14 months · Nov 3, 2025 – Dec 24, 2026",
      },
      notes: ["Cup depth 48.7% is stretched versus a textbook 12–35% base."],
    },
  };
}

describe("phone cup and handle details", () => {
  it("keeps callout layout available while the phone sheet carries the full rim and handle notes", () => {
    const pattern = pltrCup();
    const projector: Projector = {
      width: 390,
      height: 640,
      plotWidth: 330,
      x: (time) => {
        const order = ["2025-11-03", "2026-06-22", "2026-10-12", "2026-11-16"];
        const idx = order.indexOf(String(time));
        return idx < 0 ? 20 : 30 + idx * 70;
      },
      y: (price) => 600 - price,
    };
    const boxes = layoutCupHandleCallouts(pattern, projector);
    assert.equal(boxes.length, 4);
    const card = patternHelpCard(pattern);
    assert.match(card.why, /Left rim \$207\.52 on 2025-11-03/);
    assert.match(card.why, /handle low \$142\.28 on 2026-11-20/);
    assert.match(card.why, /48\.7%/);
    assert.match(card.why, /stretched versus a textbook/);
    assert.match(card.why, /Base forming: ~14 months/);
  });
});
