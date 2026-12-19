import {
  HOMILY_BBE_BLUE,
  HOMILY_BBE_RED,
  HOMILY_CHIP,
  HOMILY_HVN,
} from "@/lib/charts/homily/palette";
import type { BbeRibbonPoint } from "@/lib/charts/homily/bbe";
import type { CyqSnapshot } from "@/lib/charts/homily/cyq";
import type { HvnRay } from "@/lib/charts/homily/hvn";
import type { ChartTime } from "@/lib/charts/types";
import type { Projector } from "@/app/components/tvchart/paintOverlay";

function fillQuad(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1a: number,
  y1b: number,
  x2: number,
  y2a: number,
  y2b: number,
  color: string,
) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1a);
  ctx.lineTo(x2, y2a);
  ctx.lineTo(x2, y2b);
  ctx.lineTo(x1, y1b);
  ctx.closePath();
  ctx.fill();
}

/** Canvas ribbon. It is not a price series, so it cannot widen the candle scale. */
export function paintBbeRibbon(
  ctx: CanvasRenderingContext2D,
  ribbon: readonly BbeRibbonPoint[],
  times: readonly ChartTime[],
  p: Projector,
) {
  ctx.save();
  for (let i = 0; i < ribbon.length - 1; i++) {
    const a = ribbon[i]!;
    const b = ribbon[i + 1]!;
    if (a.fast == null || a.slow == null || b.fast == null || b.slow == null || a.bull == null) continue;
    const t1 = times[i];
    const t2 = times[i + 1];
    if (t1 == null || t2 == null) continue;
    const x1 = p.x(t1);
    const x2 = p.x(t2);
    const y1f = p.y(a.fast);
    const y1s = p.y(a.slow);
    const y2f = p.y(b.fast);
    const y2s = p.y(b.slow);
    if (x1 == null || x2 == null || y1f == null || y1s == null || y2f == null || y2s == null) continue;
    const color = a.bull ? "rgba(229, 57, 53, 0.28)" : "rgba(30, 136, 229, 0.28)";
    fillQuad(ctx, x1, y1f, y1s, x2, y2f, y2s, color);
    ctx.strokeStyle = a.bull ? HOMILY_BBE_RED : HOMILY_BBE_BLUE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1f);
    ctx.lineTo(x2, y2f);
    ctx.moveTo(x1, y1s);
    ctx.lineTo(x2, y2s);
    ctx.stroke();
  }
  ctx.restore();
}

/** Horizontal HVN rays. Prices outside the candle scale are skipped. */
export function paintHvnRays(ctx: CanvasRenderingContext2D, rays: readonly HvnRay[], p: Projector) {
  if (rays.length === 0) return;
  ctx.save();
  for (const ray of rays) {
    const y = p.y(ray.price);
    if (y == null || y < 0 || y > p.height) continue;
    ctx.fillStyle = HOMILY_HVN;
    ctx.fillRect(0, y - 3, p.width, 6);
  }
  ctx.restore();
}

/** Right-rail yellow chip histogram plus Profit / Hung Up labels. */
export function paintChipDistribution(ctx: CanvasRenderingContext2D, snapshot: CyqSnapshot, p: Projector) {
  if (snapshot.bins.length === 0) return;
  let max = 0;
  for (const bin of snapshot.bins) max = Math.max(max, bin.chips);
  if (!(max > 0)) return;
  const axisPad = 78;
  const room = Math.max(36, p.width * 0.14);
  const right = p.width - axisPad;
  ctx.save();
  ctx.globalAlpha = 0.88;
  ctx.fillStyle = HOMILY_CHIP;
  for (let i = 0; i < snapshot.bins.length; i++) {
    const bin = snapshot.bins[i]!;
    const next = snapshot.bins[i + 1];
    const y1 = p.y(next ? next.price : bin.price);
    const y2 = p.y(bin.price);
    if (y1 == null || y2 == null) continue;
    if (bin.chips <= 0) continue;
    const top = Math.min(y1, y2);
    const height = Math.max(1, Math.abs(y2 - y1));
    const width = (bin.chips / max) * room;
    ctx.fillRect(right - width, top, width, height);
  }
  ctx.globalAlpha = 1;
  ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "right";
  const labelX = right - room - 8;
  ctx.fillStyle = "rgba(19, 23, 34, 0.82)";
  ctx.fillRect(labelX - 108, 36, 112, 30);
  ctx.fillStyle = "#FDE68A";
  ctx.fillText(`Profit ${snapshot.profitPct.toFixed(1)}%`, labelX, 48);
  ctx.fillStyle = "#E4E4E7";
  ctx.fillText(`Hung Up ${snapshot.hungPct.toFixed(1)}%`, labelX, 62);
  ctx.restore();
}
