import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isPriceAxisPoint } from "./priceScaleTouch";
import {
  PATTERN_HOLD_MOVE_PX,
  PATTERN_HOLD_MS,
  PATTERN_SHEET_DISMISS_GUARD_MS,
  isTimeAxisPoint,
  patternHoldIgnoresPoint,
  patternHoldMoved,
  patternSheetBackdropCloses,
} from "./patternHold";

describe("phone pattern press-and-hold", () => {
  it("uses a hold long enough to tell apart from a pan, and cancels after a small drag", () => {
    assert.equal(PATTERN_HOLD_MS >= 350 && PATTERN_HOLD_MS <= 450, true);
    assert.equal(PATTERN_HOLD_MOVE_PX, 10);
    assert.equal(patternHoldMoved(0, 0), false);
    assert.equal(patternHoldMoved(6, 6), false);
    assert.equal(patternHoldMoved(11, 0), true);
    assert.equal(patternHoldMoved(0, 11), true);
  });

  it("leaves the price axis, time axis, and left-edge back swipe alone", () => {
    const box = { plotWidth: 390, plotHeight: 640, scaleWidth: 64, timeAxisHeight: 28, edgePx: 24 };
    assert.equal(patternHoldIgnoresPoint(12, 200, box, isPriceAxisPoint), true);
    assert.equal(patternHoldIgnoresPoint(360, 200, box, isPriceAxisPoint), true);
    assert.equal(patternHoldIgnoresPoint(180, 630, box, isPriceAxisPoint), true);
    assert.equal(patternHoldIgnoresPoint(180, 200, box, isPriceAxisPoint), false);
    assert.equal(isTimeAxisPoint(612, 640, 28), true);
    assert.equal(isTimeAxisPoint(600, 640, 28), false);
  });

  it("keeps the sheet open when the hold release lands on the backdrop", () => {
    assert.equal(
      patternSheetBackdropCloses({ downOnBackdrop: false, openedAt: 1000, now: 1001 }),
      false,
    );
    assert.equal(
      patternSheetBackdropCloses({ downOnBackdrop: true, openedAt: 1000, now: 1000 + PATTERN_SHEET_DISMISS_GUARD_MS - 1 }),
      false,
    );
    assert.equal(
      patternSheetBackdropCloses({ downOnBackdrop: true, openedAt: 1000, now: 1000 + PATTERN_SHEET_DISMISS_GUARD_MS }),
      true,
    );
  });
});
