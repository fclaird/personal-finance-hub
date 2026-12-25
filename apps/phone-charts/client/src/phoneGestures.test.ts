import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  drawerDragOffset,
  drawerShouldDismiss,
  edgeSwipeCommits,
  edgeSwipeStarts,
  scrubGestureWins,
  stepHybridSymbol,
  tickerSwipeStep,
} from "./phoneGestures";

describe("phone thumb gestures", () => {
  it("starts a back-swipe only inside the left-edge strip", () => {
    assert.equal(edgeSwipeStarts(0), true);
    assert.equal(edgeSwipeStarts(24), true);
    assert.equal(edgeSwipeStarts(25), false);
  });

  it("commits a chart edge swipe only when the drag is far and mostly horizontal", () => {
    assert.equal(edgeSwipeCommits(60, 10), true);
    assert.equal(edgeSwipeCommits(59, 0), false);
    assert.equal(edgeSwipeCommits(60, 50), false);
    assert.equal(edgeSwipeCommits(-80, 0), false);
  });

  it("dismisses the drawer after a long drag or a fast downward flick", () => {
    assert.equal(drawerDragOffset(-12), 0);
    assert.equal(drawerDragOffset(40), 40);
    assert.equal(drawerShouldDismiss(80, 0), true);
    assert.equal(drawerShouldDismiss(79, 0), false);
    assert.equal(drawerShouldDismiss(40, 0.2), false);
    assert.equal(drawerShouldDismiss(40, 0.7), true);
    assert.equal(drawerShouldDismiss(20, 1), false);
  });

  it("steps the hybrid ticker list on a horizontal pill swipe and wraps", () => {
    assert.equal(tickerSwipeStep(-36, 4), 1);
    assert.equal(tickerSwipeStep(36, 4), -1);
    assert.equal(tickerSwipeStep(20, 0), 0);
    assert.equal(tickerSwipeStep(-40, 40), 0);
    assert.equal(scrubGestureWins(4, 20), true);
    assert.equal(scrubGestureWins(30, 8), false);
    assert.deepEqual(
      ["TSLA", "NVDA", "AMD"].map((_, index, list) => stepHybridSymbol(list, list[index] ?? null, 1)),
      ["NVDA", "AMD", "TSLA"],
    );
    assert.equal(stepHybridSymbol(["TSLA", "NVDA", "AMD"], "TSLA", -1), "AMD");
    assert.equal(stepHybridSymbol([], "TSLA", 1), null);
  });
});
