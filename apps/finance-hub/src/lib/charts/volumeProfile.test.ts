import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  initialChartVisibleRange,
  lastVisibleOverlayIndex,
  PROFILE_CANDLE_GAP_PX,
  profileHistogramRoomPx,
  profileLeftEdgePx,
  profilePlotPaddingPx,
  profileRightOffsetBars,
} from "@/lib/charts/volumeProfile";
import { paintProfile, type Projector } from "@/app/components/tvchart/paintOverlay";

function legacyRoom(chartWidth: number): number {
  return Math.max(40, chartWidth * 0.16);
}

describe("volume profile width", () => {
  it("halves the previous histogram room at every chart width", () => {
    for (const width of [200, 320, 640, 960, 1280, 1920]) {
      assert.equal(profileHistogramRoomPx(width), legacyRoom(width) / 2);
    }
  });
});

describe("volume profile right padding", () => {
  it("keeps compact padding when the profile is off", () => {
    assert.equal(
      profileRightOffsetBars({
        profileVisible: false,
        chartWidth: 1200,
        plotWidth: 1128,
        barSpacing: 6,
        compactBars: 9,
      }),
      9,
    );
    assert.deepEqual(
      initialChartVisibleRange({
        barCount: 200,
        lookback: 180,
        compactExtra: 8,
        profileVisible: false,
        chartWidth: 1200,
        plotWidth: 1128,
        barSpacing: 6,
      }),
      { from: 20, to: 208 },
    );
  });

  it("opens with enough right bars that the last candle sits left of the histogram", () => {
    const chartWidth = 1200;
    const plotWidth = 1128;
    const padding = profilePlotPaddingPx(chartWidth, plotWidth);
    assert.equal(padding, Math.ceil(plotWidth - profileLeftEdgePx(chartWidth) + PROFILE_CANDLE_GAP_PX));
    assert.ok(padding > profileHistogramRoomPx(chartWidth));
    const bars = profileRightOffsetBars({
      profileVisible: true,
      chartWidth,
      plotWidth,
      barSpacing: 6,
      compactBars: 9,
    });
    assert.ok(bars * 6 >= padding);
    assert.ok(bars > 9);
    const range = initialChartVisibleRange({
      barCount: 200,
      lookback: 180,
      compactExtra: 8,
      profileVisible: true,
      chartWidth,
      plotWidth,
      barSpacing: 6,
    });
    assert.equal(range.from, 20);
    assert.ok(range.to >= 199 + bars);
    assert.ok(range.to > 208);
  });

  it("pads past a displaced overlay so the cloud stays left of the histogram", () => {
    const times = Array.from({ length: 230 }, (_, i) => i);
    const contentEnd = lastVisibleOverlayIndex(
      times,
      200,
      [[{ time: 224 }]],
      [{ index: 225 }],
    );
    assert.equal(contentEnd, 225);
    const range = initialChartVisibleRange({
      barCount: 200,
      lookback: 180,
      compactExtra: 8,
      profileVisible: true,
      chartWidth: 1200,
      plotWidth: 1128,
      barSpacing: 6,
      contentEnd,
    });
    const bars = profileRightOffsetBars({
      profileVisible: true,
      chartWidth: 1200,
      plotWidth: 1128,
      barSpacing: 6,
      compactBars: 9,
    });
    assert.ok(range.to >= contentEnd + bars);
  });
});

type Fill = { x: number; y: number; w: number; h: number; alpha: number };

function mockProfilePaint() {
  const fills: Fill[] = [];
  const strokes: Array<{ alpha: number }> = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {
      strokes.push({ alpha: this.globalAlpha });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ x, y, w, h, alpha: this.globalAlpha });
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fills, strokes };
}

describe("volume profile paint", () => {
  const bins = [
    { low: 10, high: 11, up: 25, down: 25 },
    { low: 11, high: 12, up: 100, down: 0 },
  ];
  const projector: Projector = {
    width: 1000,
    height: 400,
    x: () => 0,
    y: (price) => 400 - price * 10,
  };

  it("draws every histogram bar at half the previous width", () => {
    const { ctx, fills } = mockProfilePaint();
    paintProfile(ctx, bins, "#089981", "#F23645", projector);
    const room = profileHistogramRoomPx(projector.width);
    assert.equal(room, legacyRoom(projector.width) / 2);
    const byTop = new Map<number, number>();
    for (const fill of fills) byTop.set(fill.y, (byTop.get(fill.y) ?? 0) + fill.w);
    const totals = [...byTop.values()].sort((a, b) => a - b);
    assert.equal(totals[totals.length - 1], room);
    assert.ok(Math.abs(totals[0]! - room / 2) < 1e-9);
  });

  it("applies the requested opacity to the bars and keeps the POC stroke readable", () => {
    const { ctx, fills, strokes } = mockProfilePaint();
    paintProfile(ctx, bins, "#089981", "#F23645", projector, { up: true, down: true }, 0.4);
    assert.ok(fills.length > 0);
    for (const fill of fills) assert.equal(fill.alpha, 0.4);
    assert.equal(strokes.length, 1);
    assert.ok(strokes[0]!.alpha >= 0.9);
  });
});
