import { mapOverlayY, overlayRange, type RsPoint, type SwingPivot } from "@/lib/charts/marketSurge/calc";
import type { ChartTime } from "@/lib/charts/types";
import type { Projector } from "@/app/components/tvchart/paintOverlay";

export const MS_RS_COLOR = "#60A5FA";
export const MS_PIVOT_COLOR = "#93C5FD";
export const MS_BUY_ZONE = "rgba(147, 197, 253, 0.34)";
export const MS_SWING_HIGH = "#F4F4F5";
export const MS_SWING_LOW = "#D4D4D8";
export const MS_EPS_COLOR = "#FBBF24";

function onPane(y: number | null, height: number): y is number {
  return y != null && y >= 0 && y <= height;
}

export function paintRelativeStrength(
  ctx: CanvasRenderingContext2D,
  points: readonly RsPoint[],
  p: Projector,
) {
  const mapped: Array<{ x: number; value: number }> = [];
  for (const point of points) {
    const x = p.x(point.time);
    if (x == null || !Number.isFinite(point.value)) continue;
    mapped.push({ x, value: point.value });
  }
  const range = overlayRange(mapped.map((row) => row.value));
  if (!range || mapped.length < 2) return;
  const top = 18;
  const bottom = Math.max(top + 24, p.height * 0.42);
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = MS_RS_COLOR;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  let started = false;
  for (const row of mapped) {
    const y = mapOverlayY(row.value, range.min, range.max, top, bottom);
    if (y == null) continue;
    if (!started) {
      ctx.moveTo(row.x, y);
      started = true;
    } else {
      ctx.lineTo(row.x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

export function paintSwingLabels(
  ctx: CanvasRenderingContext2D,
  pivots: readonly SwingPivot[],
  p: Projector,
) {
  ctx.save();
  ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  for (const pivot of pivots) {
    const x = p.x(pivot.time);
    const y = p.y(pivot.price);
    if (x == null || !onPane(y, p.height)) continue;
    const label = pivot.price >= 100 ? pivot.price.toFixed(0) : pivot.price.toFixed(2);
    ctx.fillStyle = pivot.kind === "high" ? MS_SWING_HIGH : MS_SWING_LOW;
    ctx.fillText(label, x, pivot.kind === "high" ? y - 6 : y + 12);
  }
  ctx.restore();
}

export function paintPivotBuyZone(
  ctx: CanvasRenderingContext2D,
  zone: { pivot: number; low: number; high: number } | null,
  showPivot: boolean,
  p: Projector,
) {
  if (!zone) return;
  const yLow = p.y(zone.low);
  const yHigh = p.y(zone.high);
  const yPivot = p.y(zone.pivot);
  ctx.save();
  if (showPivot && onPane(yLow, p.height) && onPane(yHigh, p.height)) {
    const top = Math.min(yLow!, yHigh!);
    const height = Math.abs(yLow! - yHigh!);
    ctx.fillStyle = MS_BUY_ZONE;
    ctx.fillRect(0, top, p.width, Math.max(1, height));
  } else if (showPivot && (onPane(yLow, p.height) || onPane(yHigh, p.height))) {
    const top = Math.max(0, Math.min(yLow ?? 0, yHigh ?? p.height));
    const bottom = Math.min(p.height, Math.max(yLow ?? 0, yHigh ?? p.height));
    if (bottom > top) {
      ctx.fillStyle = MS_BUY_ZONE;
      ctx.fillRect(0, top, p.width, bottom - top);
    }
  }
  if (showPivot && onPane(yPivot, p.height)) {
    ctx.strokeStyle = MS_PIVOT_COLOR;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(0, yPivot!);
    ctx.lineTo(p.width, yPivot!);
    ctx.stroke();
  }
  ctx.restore();
}

export function paintEarningsMarkers(
  ctx: CanvasRenderingContext2D,
  times: readonly ChartTime[],
  p: Projector,
) {
  ctx.save();
  ctx.fillStyle = MS_EPS_COLOR;
  ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  const y = Math.max(24, p.height * 0.76);
  for (const time of times) {
    const x = p.x(time);
    if (x == null) continue;
    ctx.beginPath();
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x - 4, y);
    ctx.lineTo(x + 4, y);
    ctx.closePath();
    ctx.fill();
    ctx.fillText("EPS", x, y - 10);
  }
  ctx.restore();
}
