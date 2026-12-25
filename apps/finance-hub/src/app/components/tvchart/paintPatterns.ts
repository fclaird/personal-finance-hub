import { patternTargetText, type ChartPattern } from "@/lib/charts/patterns";
import type { Projector } from "@/app/components/tvchart/paintOverlay";

const CONTOUR = "rgba(196, 181, 253, 0.88)";
const NECKLINE = "rgba(251, 191, 36, 0.9)";
const TARGET = "rgba(52, 211, 153, 0.9)";
const INVALIDATION = "rgba(252, 165, 165, 0.9)";
const LABEL = "#f4f4f5";

function xy(p: Projector, time: ChartPattern["contour"][number]["time"], price: number): { x: number; y: number } | null {
  const x = p.x(time);
  const y = p.y(price);
  if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function clipY(y: number, height: number): boolean {
  return y >= 0 && y <= height;
}

function drawDashedLevel(
  ctx: CanvasRenderingContext2D,
  p: Projector,
  price: number,
  x1: number,
  x2: number,
  color: string,
  label: string,
) {
  const y = p.y(price);
  if (y == null || !clipY(y, p.height)) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.75;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(Math.max(0, x1), y);
  ctx.lineTo(Math.min(p.width, x2), y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  const textX = Math.max(8, Math.min(x1, p.width - 120));
  ctx.fillStyle = "rgba(19, 23, 34, 0.82)";
  const width = ctx.measureText(label).width;
  ctx.fillRect(textX - 2, y - 14, width + 6, 13);
  ctx.fillStyle = LABEL;
  ctx.fillText(label, textX, y - 3);
  ctx.restore();
}

/** Canvas overlay. Uses price/time coordinates only, so Lightweight Charts autoscale stays on the candles. */
export function paintPatterns(ctx: CanvasRenderingContext2D, patterns: readonly ChartPattern[], p: Projector) {
  if (!patterns.length) return;
  for (const pattern of patterns) {
    const contour = pattern.contour
      .map((point) => xy(p, point.time, point.price))
      .filter((point): point is { x: number; y: number } => point != null);
    if (contour.length >= 2) {
      ctx.save();
      ctx.strokeStyle = CONTOUR;
      ctx.lineWidth = 2.25;
      ctx.setLineDash([]);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(contour[0]!.x, contour[0]!.y);
      for (let i = 1; i < contour.length; i++) ctx.lineTo(contour[i]!.x, contour[i]!.y);
      ctx.stroke();
      ctx.restore();
    }

    const neckStart = xy(p, pattern.neckline.start.time, pattern.neckline.start.price);
    const neckEndX = p.x(pattern.endTime) ?? p.width - 8;
    const neckEndY = p.y(pattern.neckline.end.price);
    if (neckStart && neckEndY != null && (clipY(neckStart.y, p.height) || clipY(neckEndY, p.height))) {
      ctx.save();
      ctx.strokeStyle = NECKLINE;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(neckStart.x, neckStart.y);
      ctx.lineTo(Math.min(p.width - 4, Math.max(neckEndX, neckStart.x + 24)), neckEndY);
      ctx.stroke();
      ctx.restore();
    }

    const left = Math.max(8, contour[0]?.x ?? 8);
    const right = Math.min(p.width - 8, Math.max(left + 48, (p.x(pattern.endTime) ?? p.width - 12) + 28));
    const targetLabel = pattern.targetReached
      ? patternTargetText(pattern)
      : `Target $${pattern.target.toFixed(2)} (${pattern.targetPct >= 0 ? "+" : ""}${pattern.targetPct.toFixed(1)}%)`;
    drawDashedLevel(ctx, p, pattern.target, left, right, TARGET, targetLabel);
    drawDashedLevel(ctx, p, pattern.invalidation, left, right, INVALIDATION, `Inv $${pattern.invalidation.toFixed(2)}`);
  }
}
