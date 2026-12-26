import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyOverlayOffset,
  clampOverlayPoint,
  placePatternReadout,
} from "@/lib/charts/patternOverlayLayout";

describe("pattern overlay placement", () => {
  it("parks the readout beside the pattern badge instead of the chart corner", () => {
    const placed = placePatternReadout(
      { x: 420, y: 80, width: 160, height: 24 },
      { width: 280, height: 32 },
      { width: 900, height: 480 },
      820,
    );
    assert.ok(placed.left >= 420, "readout should stay near the pattern badge");
    assert.ok(placed.top >= 80);
    assert.ok(placed.left + 280 <= 900 - 8);
    assert.ok(placed.top + 32 <= 480 - 8);
  });

  it("clamps a dragged overlay inside the chart container", () => {
    const clamped = clampOverlayPoint({ left: -40, top: 900 }, { width: 200, height: 80 }, { width: 400, height: 300 });
    assert.equal(clamped.left, 8);
    assert.equal(clamped.top, 300 - 80 - 8);
    const dragged = applyOverlayOffset({ left: 40, top: 40 }, { dx: 500, dy: -80 }, { width: 120, height: 40 }, { width: 300, height: 200 });
    assert.equal(dragged.left, 300 - 120 - 8);
    assert.equal(dragged.top, 8);
  });
});
