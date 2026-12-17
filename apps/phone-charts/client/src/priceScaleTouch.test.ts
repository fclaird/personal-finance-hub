import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  autoscaleOnSeriesChange,
  DEFAULT_LOG_FORMULA,
  dragScaleCoeff,
  isPriceAxisPoint,
  logFormulaForPriceRange,
  pinchScaleCoeff,
  PriceAxisSession,
  priceAxisHitWidth,
  PRICE_AXIS_MIN_PX,
  scalePriceRange,
  toLog,
  type AxisSample,
  type ScaleReading,
} from "./priceScaleTouch.ts";

function reading(over: Partial<ScaleReading> = {}): ScaleReading {
  return {
    plotWidth: 390,
    plotHeight: 640,
    scaleWidth: 72,
    timeAxisHeight: 28,
    range: { from: 100, to: 200 },
    mode: "linear",
    ...over,
  };
}

function finger(id: number, x: number, y: number, onAxis = true): AxisSample {
  return { id, x, y, onAxis };
}

describe("price axis hit target", () => {
  it("keeps a thumb-sized strip on the price labels and off the time axis", () => {
    const width = priceAxisHitWidth(72, 390);
    assert.ok(width >= PRICE_AXIS_MIN_PX);
    assert.ok(width < 390 * 0.34);
    assert.equal(isPriceAxisPoint(390 - 20, 200, 390, 640, 72, 28), true);
    assert.equal(isPriceAxisPoint(40, 200, 390, 640, 72, 28), false);
    assert.equal(isPriceAxisPoint(370, 630, 390, 640, 72, 28), false);
  });
});

describe("price range scaling", () => {
  it("zooms a linear window around its center", () => {
    assert.deepEqual(scalePriceRange({ from: 80, to: 120 }, 2, "linear"), { from: 60, to: 140 });
    const tighter = scalePriceRange({ from: 80, to: 120 }, 0.5, "linear");
    assert.deepEqual(tighter, { from: 90, to: 110 });
  });

  it("zooms a log window around the log center and writes log units", () => {
    const formula = DEFAULT_LOG_FORMULA;
    const next = scalePriceRange({ from: 80, to: 160 }, 0.5, "log", formula);
    assert.ok(next);
    const center = (toLog(80, formula) + toLog(160, formula)) / 2;
    const scaled = (toLog(next.from, formula) + toLog(next.to, formula)) / 2;
    assert.ok(Math.abs(center - scaled) < 1e-9);
    assert.ok(next.to - next.from < 80);
    assert.equal(logFormulaForPriceRange(80, 160).logicalOffset, 4);
    assert.equal(logFormulaForPriceRange(10, 10.4).logicalOffset, 5);
  });

  it("drags up to zoom in and down to zoom out", () => {
    const up = dragScaleCoeff(400, 200, 80);
    const down = dragScaleCoeff(400, 200, 320);
    assert.ok(up < 1);
    assert.ok(down > 1);
    assert.ok(pinchScaleCoeff(120, 240) < 1);
    assert.ok(pinchScaleCoeff(240, 120) > 1);
  });

  it("resets autoscale when the symbol or timeframe changes and keeps a manual scale on an update", () => {
    assert.equal(autoscaleOnSeriesChange(null, "AAPL:1d"), true);
    assert.equal(autoscaleOnSeriesChange("AAPL:1d", "MSFT:1d"), true);
    assert.equal(autoscaleOnSeriesChange("AAPL:1d", "AAPL:60"), true);
    assert.equal(autoscaleOnSeriesChange("AAPL:1d", "AAPL:1d"), false);
  });
});

describe("price axis gestures", () => {
  const onAxis = reading();

  it("ignores a touch on the candle plot", () => {
    const session = new PriceAxisSession();
    const plot = finger(1, 40, 200, false);
    const effect = session.pointerDown(plot, [plot], 0, onAxis);
    assert.equal(effect.capture, false);
    assert.equal(session.pointerMove([plot], onAxis).type, "none");
  });

  it("stretches the dollar scale with a vertical drag and does not treat that as a double tap", () => {
    const session = new PriceAxisSession();
    const start = finger(1, 360, 300);
    assert.equal(session.pointerDown(start, [start], 1_000, onAxis).type, "none");
    const moved = finger(1, 360, 120);
    const effect = session.pointerMove([moved], onAxis);
    assert.equal(effect.type, "scale");
    if (effect.type !== "scale") return;
    assert.ok(effect.range.to - effect.range.from < 100);
    assert.ok(Math.abs((effect.range.from + effect.range.to) / 2 - 150) < 1e-6);
    assert.deepEqual(effect.internal, effect.range);
    const up = session.pointerUp(moved, [], 1_200, { ...onAxis, range: effect.range });
    assert.equal(up.type, "none");
    assert.equal(up.capture, true);
  });

  it("compresses the scale when the drag goes down", () => {
    const session = new PriceAxisSession();
    const start = finger(1, 360, 200);
    session.pointerDown(start, [start], 0, onAxis);
    const effect = session.pointerMove([finger(1, 360, 480)], onAxis);
    assert.equal(effect.type, "scale");
    if (effect.type !== "scale") return;
    assert.ok(effect.range.to - effect.range.from > 100);
  });

  it("pinch-spreads the axis to zoom in and pinch-closes it to zoom out", () => {
    const session = new PriceAxisSession();
    const a = finger(1, 360, 180);
    const b = finger(2, 360, 420);
    session.pointerDown(a, [a], 0, onAxis);
    session.pointerDown(b, [a, b], 20, onAxis);
    const spread = session.pointerMove([finger(1, 360, 80), finger(2, 360, 540)], onAxis);
    assert.equal(spread.type, "scale");
    if (spread.type !== "scale") return;
    assert.ok(spread.range.to - spread.range.from < 100);

    const closing = new PriceAxisSession();
    closing.pointerDown(a, [a], 0, onAxis);
    closing.pointerDown(b, [a, b], 20, onAxis);
    const closed = closing.pointerMove([finger(1, 360, 260), finger(2, 360, 340)], onAxis);
    assert.equal(closed.type, "scale");
    if (closed.type !== "scale") return;
    assert.ok(closed.range.to - closed.range.from > 100);
  });

  it("does not pinch when the second finger is on the plot", () => {
    const session = new PriceAxisSession();
    const axis = finger(1, 360, 200);
    const plot = finger(2, 30, 400, false);
    session.pointerDown(axis, [axis], 0, onAxis);
    session.pointerDown(plot, [axis, plot], 30, onAxis);
    const effect = session.pointerMove([axis, finger(2, 30, 120, false)], onAxis);
    assert.equal(effect.type, "none");
  });

  it("double-taps the axis to reset and ignores a single tap", () => {
    const session = new PriceAxisSession();
    const tap = (at: number) => {
      const point = finger(1, 360, 240);
      session.pointerDown(point, [point], at, onAxis);
      return session.pointerUp(point, [], at + 40, onAxis);
    };
    assert.equal(tap(1_000).type, "none");
    assert.equal(tap(1_280).type, "reset");
  });

  it("keeps the log formula from the autoscale window until reset", () => {
    const session = new PriceAxisSession();
    const start = reading({ mode: "log", range: { from: 100, to: 104 } });
    const down = finger(1, 360, 620);
    session.pointerDown(down, [down], 0, start);
    const first = session.pointerMove([finger(1, 360, 5)], start);
    assert.equal(first.type, "scale");
    if (first.type !== "scale") return;
    const wide = logFormulaForPriceRange(100, 104);
    assert.ok(first.range.to - first.range.from < 1);
    assert.ok(Math.abs(first.internal.from - toLog(first.range.from, wide)) < 1e-9);
    session.pointerUp(finger(1, 360, 40), [], 80, { ...start, range: first.range });

    const tight = logFormulaForPriceRange(first.range.from, first.range.to);
    assert.notEqual(tight.logicalOffset, wide.logicalOffset);
    const again = finger(1, 360, 300);
    const zoomed = reading({ mode: "log", range: first.range });
    session.pointerDown(again, [again], 200, zoomed);
    const second = session.pointerMove([finger(1, 360, 80)], zoomed);
    assert.equal(second.type, "scale");
    if (second.type !== "scale") return;
    assert.ok(Math.abs(second.internal.from - toLog(second.range.from, wide)) < 1e-6);
    assert.ok(Math.abs(second.internal.from - toLog(second.range.from, tight)) > 1e-3);

    session.resetSeries();
    session.pointerDown(again, [again], 400, zoomed);
    const afterReset = session.pointerMove([finger(1, 360, 80)], zoomed);
    assert.equal(afterReset.type, "scale");
    if (afterReset.type !== "scale") return;
    assert.ok(Math.abs(afterReset.internal.from - toLog(afterReset.range.from, tight)) < 1e-6);
  });
});
