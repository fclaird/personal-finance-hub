import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isPatternOverlayTarget,
  patternHoverHeld,
  patternPointerClearsHover,
  shouldKeepPatternHoverOnLeave,
} from "@/lib/charts/patternHoverSession";
import {
  applyOverlayOffset,
  overlayDragOffset,
  PATTERN_CARD_HEIGHT,
  PATTERN_CARD_WIDTH,
} from "@/lib/charts/patternOverlayLayout";

const idle = { badgeHover: false, cardHover: false, readoutDrag: false, cardDrag: false };

describe("pattern explanation card hover session", () => {
  it("keeps the card open while the explanation card is dragged", () => {
    const dragging = { ...idle, cardHover: true, cardDrag: true };
    assert.equal(patternHoverHeld(dragging), true);
    assert.equal(patternPointerClearsHover(1, dragging), false);
    assert.equal(patternPointerClearsHover(1, idle), true);
  });

  it("updates the explanation card offset while dragging and clamps inside the chart stage", () => {
    const next = overlayDragOffset({ dx: 0, dy: 0 }, { x: 800, y: 120 }, { x: 860, y: 150 });
    assert.deepEqual(next, { dx: 60, dy: 30 });
    const placed = applyOverlayOffset(
      { left: 774, top: 80 },
      next,
      { width: PATTERN_CARD_WIDTH, height: PATTERN_CARD_HEIGHT },
      { width: 1180, height: 820 },
    );
    assert.ok(placed.left >= 8);
    assert.ok(placed.top >= 8);
    assert.ok(placed.left + PATTERN_CARD_WIDTH <= 1180 - 8);
    assert.ok(placed.top + PATTERN_CARD_HEIGHT <= 820 - 8);
  });

  it("does not drop hover when the pointer moves from the badge onto the explanation card", () => {
    const card = {
      closest: (selector: string) => (selector.includes("data-pattern-hover-card") ? card : null),
    };
    assert.equal(isPatternOverlayTarget(card as unknown as EventTarget), true);
    assert.equal(
      shouldKeepPatternHoverOnLeave({
        relatedTarget: card as unknown as EventTarget,
        hold: idle,
      }),
      true,
    );
    assert.equal(shouldKeepPatternHoverOnLeave({ relatedTarget: null, hold: idle }), false);
  });
});
