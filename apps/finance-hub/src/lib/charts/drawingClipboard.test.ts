import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  copyDrawing,
  drawingPasteOffset,
  duplicateDrawing,
  pasteDrawingFromClipboard,
  storeDrawingClipboard,
  visiblePriceSpan,
} from "@/lib/charts/drawingClipboard";
import type { Drawing } from "@/lib/charts/drawings";

const STYLE = { color: "#E4E4E7", width: 2 as const, dash: "solid" as const };

const hline: Drawing = {
  id: "hline-1",
  type: "hline",
  a: { time: "2024-01-02", price: 100 },
  ...STYLE,
};

const trend: Drawing = {
  id: "trend-1",
  type: "trend",
  a: { time: "2024-01-02", price: 100 },
  b: { time: "2024-01-05", price: 110 },
  extend: "right",
  ...STYLE,
};

const channel: Drawing = {
  id: "channel-1",
  type: "channel",
  a: { time: "2024-01-02", price: 100 },
  b: { time: "2024-01-05", price: 110 },
  c: { time: "2024-01-02", price: 104 },
  ...STYLE,
};

describe("drawing copy and paste", () => {
  it("copies a drawing without sharing point objects", () => {
    const copied = copyDrawing(trend);
    assert.equal(copied.id, trend.id);
    assert.notEqual(copied.a, trend.a);
    copied.a.price = 1;
    assert.equal(trend.a.price, 100);
  });

  it("pastes a duplicate with a fresh id and a visible vertical offset", () => {
    const clipboard = storeDrawingClipboard(hline);
    const first = pasteDrawingFromClipboard(clipboard, 50, "hline-copy-1");
    assert.equal(first.drawing.id, "hline-copy-1");
    assert.notEqual(first.drawing.id, hline.id);
    assert.equal(first.drawing.type, "hline");
    assert.equal(first.drawing.a.price, 100 + drawingPasteOffset(50, 1));
    assert.equal(first.drawing.a.time, hline.a.time);
    assert.equal(hline.a.price, 100);
  });

  it("offsets each later paste from the same copied line", () => {
    const clipboard = storeDrawingClipboard(trend);
    const first = pasteDrawingFromClipboard(clipboard, 50, "trend-copy-1");
    const second = pasteDrawingFromClipboard(first.clipboard, 50, "trend-copy-2");
    assert.equal(first.drawing.id, "trend-copy-1");
    assert.equal(second.drawing.id, "trend-copy-2");
    assert.notEqual(first.drawing.id, second.drawing.id);
    assert.equal(first.drawing.a.price, 100 + drawingPasteOffset(50, 1));
    assert.equal(second.drawing.a.price, 100 + drawingPasteOffset(50, 2));
    assert.equal(second.drawing.type === "trend" ? second.drawing.b.price : null, 110 + drawingPasteOffset(50, 2));
    assert.equal(second.clipboard.pastes, 2);
  });

  it("shifts every channel anchor and keeps style", () => {
    const pasted = duplicateDrawing(channel, "channel-copy", 2);
    assert.equal(pasted.id, "channel-copy");
    assert.equal(pasted.a.price, 102);
    assert.equal(pasted.type === "channel" ? pasted.b.price : null, 112);
    assert.equal(pasted.type === "channel" ? pasted.c.price : null, 106);
    assert.equal(pasted.color, channel.color);
  });

  it("uses about 2% of the visible price range, with a floor so the copy is never pixel-identical", () => {
    assert.equal(drawingPasteOffset(50, 1), 1);
    assert.equal(drawingPasteOffset(50, 2), 2);
    assert.equal(drawingPasteOffset(0.1, 1), 0.01);
    assert.equal(visiblePriceSpan([{ high: 120, low: 100, close: 110 }]), 20);
  });
});
