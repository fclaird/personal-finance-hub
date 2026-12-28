import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_INDICATORS, sanitizeIndicatorSettings } from "@/lib/charts/indicatorSettings";
import {
  distToSegment,
  drawingDocumentOnLoad,
  drawingsOnChart,
  emptyDrawingDocument,
  fibPrices,
  hexToRgba,
  parallelEnd,
  parseDrawingDocument,
  snapToOhlc,
} from "@/lib/charts/drawings";

describe("drawing geometry", () => {
  it("computes fib prices from the two anchors", () => {
    const levels = fibPrices(100, 80);
    assert.equal(levels.find((level) => level.ratio === 0.5)!.price, 90);
    // 100 + (80-100) * 0.618 = 87.64
    assert.ok(Math.abs(levels.find((level) => level.ratio === 0.618)!.price - 87.64) < 1e-9);
  });

  it("offsets the parallel endpoint by the base segment", () => {
    const end = parallelEnd({ time: 0, price: 10 }, { time: 4, price: 14 }, { time: 0, price: 12 });
    assert.equal(end.dTime, 4);
    assert.equal(end.dPrice, 16);
  });

  it("snaps to the nearest OHLC within the pixel threshold", () => {
    const snapped = snapToOhlc(10.2, { open: 9, high: 12, low: 8, close: 10 }, (price) => -price, 1);
    assert.equal(snapped, 10);
    const far = snapToOhlc(10.2, { open: 9, high: 12, low: 8, close: 10 }, (price) => -price, 0.1);
    assert.equal(far, 10.2);
  });

  it("measures distance to a segment", () => {
    assert.equal(distToSegment(0, 1, 0, 0, 10, 0), 1);
  });

  it("rejects a drawing document with a bad color", () => {
    assert.equal(
      parseDrawingDocument({
        version: 1,
        locked: false,
        hidden: false,
        drawings: [
          {
            id: "a",
            type: "hline",
            a: { time: "2024-01-02", price: 10 },
            color: "red",
            width: 2,
            dash: "solid",
          },
        ],
      }),
      null,
    );
    const ok = parseDrawingDocument({
      version: 1,
      locked: true,
      hidden: false,
      drawings: [
        {
          id: "a",
          type: "trend",
          a: { time: "2024-01-02", price: 10 },
          b: { time: "2024-01-05", price: 12 },
          color: "#E4E4E7",
          width: 2,
          dash: "dashed",
        },
      ],
    });
    assert.equal(ok?.locked, true);
    assert.equal(ok?.drawings.length, 1);
    const extended = parseDrawingDocument({
      version: 1,
      locked: false,
      hidden: false,
      drawings: [
        {
          id: "t",
          type: "trend",
          a: { time: "2024-01-02", price: 10 },
          b: { time: "2024-02-02", price: 12 },
          color: "#E4E4E7",
          width: 2,
          dash: "solid",
          extend: "both",
        },
      ],
    });
    assert.equal(extended?.drawings[0]?.type === "trend" ? extended.drawings[0].extend : null, "both");
  });

  it("starts a chart session with existing lines locked", () => {
    assert.equal(emptyDrawingDocument().locked, true);
    const saved = parseDrawingDocument({
      version: 1,
      locked: false,
      hidden: false,
      drawings: [
        {
          id: "old",
          type: "hline",
          a: { time: "2024-01-02", price: 10 },
          color: "#E4E4E7",
          width: 2,
          dash: "solid",
        },
      ],
    });
    assert.equal(saved?.locked, false);
    const loaded = drawingDocumentOnLoad(saved!);
    assert.equal(loaded.locked, true);
    assert.equal(loaded.drawings[0]?.id, "old");
    assert.equal(drawingDocumentOnLoad({ ...saved!, locked: true }).locked, true);
  });

  it("keeps every drawing when the chart interval changes", () => {
    const saved = parseDrawingDocument({
      version: 1,
      locked: false,
      hidden: false,
      drawings: [
        {
          id: "daily",
          type: "trend",
          a: { time: "2024-01-02", price: 100 },
          b: { time: "2024-02-02", price: 120 },
          color: "#E4E4E7",
          width: 2,
          dash: "solid",
        },
        {
          id: "intra",
          type: "ray",
          a: { time: 1_704_196_200, price: 10 },
          b: { time: 1_704_199_200, price: 11 },
          color: "#E4E4E7",
          width: 1,
          dash: "solid",
        },
      ],
    });
    assert.ok(saved);
    assert.deepEqual(
      drawingsOnChart(saved.drawings).map((drawing) => drawing.id),
      ["daily", "intra"],
    );
  });
});

describe("indicator defaults", () => {
  it("shows the moving-average ribbon and Ichimoku, and hides the rest", () => {
    assert.deepEqual(
      DEFAULT_INDICATORS.ma.filter((ma) => ma.visible).map((ma) => ma.period),
      [20, 50, 200],
    );
    assert.equal(DEFAULT_INDICATORS.ma.some((ma) => ma.basis === "week" && !ma.visible), true);
    assert.equal(DEFAULT_INDICATORS.ichimoku.visible, true);
    assert.equal(DEFAULT_INDICATORS.ichimoku.displacement, 26);
    assert.equal(DEFAULT_INDICATORS.bb.visible, false);
    assert.equal(DEFAULT_INDICATORS.bmsb.visible, false);
    assert.equal(DEFAULT_INDICATORS.vwap.visible, false);
    assert.equal(DEFAULT_INDICATORS.volume.visible, false);
    assert.equal(DEFAULT_INDICATORS.profile.visible, false);
    assert.equal(DEFAULT_INDICATORS.patterns.visible, false);
  });

  it("keeps a saved Bollinger toggle and falls back when a period is garbage", () => {
    const next = sanitizeIndicatorSettings({ bb: { visible: true, period: "nope" }, ma: [{ period: 21 }] });
    assert.equal(next.bb.visible, true);
    assert.equal(next.bb.period, DEFAULT_INDICATORS.bb.period);
    assert.equal(next.ma.length, 1);
    assert.equal(next.ma[0]!.period, 21);
    assert.equal(next.ma[0]!.type, "sma");
    assert.equal(next.vwap.visible, false);
  });
});

describe("hex colors", () => {
  it("adds an alpha channel", () => {
    assert.equal(hexToRgba("#089981", 0.28), "rgba(8, 153, 129, 0.28)");
  });
});
