import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyOverlayOffset,
  clampOverlayPoint,
  PATTERN_CARD_HEIGHT,
  PATTERN_CARD_WIDTH,
  PATTERN_READOUT_WIDTH,
  patternReadoutSize,
  placePatternReadout,
} from "@/lib/charts/patternOverlayLayout";
import { placePatternTooltip } from "@/lib/charts/patternHelp";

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

  it("clamps the PLTR daily readout and explanation card inside a 1180-wide chart stage", () => {
    const viewport = { width: 1180, height: 820 };
    const readoutSize = patternReadoutSize(viewport);
    assert.equal(readoutSize.width, PATTERN_READOUT_WIDTH);
    const readout = applyOverlayOffset(
      { left: 774, top: 48 },
      { dx: 0, dy: 0 },
      readoutSize,
      viewport,
    );
    assert.equal(readout.left, 1180 - PATTERN_READOUT_WIDTH - 8);
    assert.ok(readout.left + readoutSize.width <= viewport.width - 8);

    const cardSize = { width: PATTERN_CARD_WIDTH, height: PATTERN_CARD_HEIGHT };
    const card = placePatternTooltip({ x: 1100, y: 80 }, cardSize, viewport);
    assert.ok(card.left >= 8);
    assert.ok(card.top >= 8);
    assert.ok(card.left + cardSize.width <= viewport.width - 8);
    assert.ok(card.top + cardSize.height <= viewport.height - 8);

    const draggedCard = applyOverlayOffset(card, { dx: 400, dy: 400 }, cardSize, viewport);
    assert.equal(draggedCard.left, viewport.width - cardSize.width - 8);
    assert.equal(draggedCard.top, viewport.height - cardSize.height - 8);
  });
});
