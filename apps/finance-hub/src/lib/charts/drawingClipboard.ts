import type { Drawing, DrawPoint } from "@/lib/charts/drawings";

export const DRAWING_PASTE_RANGE_FRACTION = 0.02;
export const DRAWING_PASTE_MIN_OFFSET = 0.01;

export type DrawingClipboard = {
  drawing: Drawing;
  pastes: number;
};

function shiftPoint(point: DrawPoint, priceOffset: number): DrawPoint {
  return { ...point, price: point.price + priceOffset };
}

/** Deep-enough copy so later edits to the chart drawing cannot mutate the clipboard. */
export function copyDrawing(drawing: Drawing): Drawing {
  if (drawing.type === "channel") {
    return { ...drawing, a: { ...drawing.a }, b: { ...drawing.b }, c: { ...drawing.c } };
  }
  if (drawing.type === "hline" || drawing.type === "text") {
    return { ...drawing, a: { ...drawing.a } };
  }
  return { ...drawing, a: { ...drawing.a }, b: { ...drawing.b } };
}

export function visiblePriceSpan(bars: readonly { high: number; low: number; close: number }[]): number {
  let min = Infinity;
  let max = -Infinity;
  let lastClose = 0;
  for (const bar of bars) {
    if (Number.isFinite(bar.low) && bar.low < min) min = bar.low;
    if (Number.isFinite(bar.high) && bar.high > max) max = bar.high;
    if (Number.isFinite(bar.close)) lastClose = bar.close;
  }
  const span = max - min;
  if (Number.isFinite(span) && span > 0) return span;
  const fallback = Math.abs(lastClose) * DRAWING_PASTE_RANGE_FRACTION;
  return fallback > 0 ? fallback : 1;
}

/** Each paste steps another ~2% of the visible price range so duplicates stay visible. */
export function drawingPasteOffset(priceSpan: number, pasteIndex: number): number {
  const span = Number.isFinite(priceSpan) && priceSpan > 0 ? priceSpan : 1;
  const step = Math.max(span * DRAWING_PASTE_RANGE_FRACTION, DRAWING_PASTE_MIN_OFFSET);
  const index = Number.isFinite(pasteIndex) && pasteIndex > 0 ? Math.round(pasteIndex) : 1;
  return step * index;
}

export function duplicateDrawing(source: Drawing, id: string, priceOffset: number): Drawing {
  if (source.type === "channel") {
    return {
      ...source,
      id,
      a: shiftPoint(source.a, priceOffset),
      b: shiftPoint(source.b, priceOffset),
      c: shiftPoint(source.c, priceOffset),
    };
  }
  if (source.type === "hline" || source.type === "text") {
    return { ...source, id, a: shiftPoint(source.a, priceOffset) };
  }
  return {
    ...source,
    id,
    a: shiftPoint(source.a, priceOffset),
    b: shiftPoint(source.b, priceOffset),
  };
}

export function pasteDrawingFromClipboard(
  clipboard: DrawingClipboard,
  priceSpan: number,
  id: string,
): { drawing: Drawing; clipboard: DrawingClipboard } {
  const pastes = clipboard.pastes + 1;
  return {
    drawing: duplicateDrawing(clipboard.drawing, id, drawingPasteOffset(priceSpan, pastes)),
    clipboard: { drawing: clipboard.drawing, pastes },
  };
}

export function storeDrawingClipboard(drawing: Drawing): DrawingClipboard {
  return { drawing: copyDrawing(drawing), pastes: 0 };
}
