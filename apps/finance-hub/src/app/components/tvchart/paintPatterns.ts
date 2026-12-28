import { distToSegment } from "@/lib/charts/drawings";
import { timeBarsAhead } from "@/lib/charts/futureDraw";
import {
  isStraightEdgedPattern,
  patternBadgeLabel,
  patternIsHistorical,
  patternTargetText,
  type ChartPattern,
} from "@/lib/charts/patterns";
import type { ChartInterval, ChartTime } from "@/lib/charts/types";
import type { Projector } from "@/app/components/tvchart/paintOverlay";

const CONTOUR = "rgba(196, 181, 253, 0.88)";
const CUP_GOLD = "rgba(245, 197, 66, 0.96)";
const CUP_GOLD_SOFT = "rgba(245, 197, 66, 0.82)";
const CUP_CALLOUT_FILL = "rgba(10, 10, 10, 0.94)";
const CUP_CALLOUT_TEXT = "#f4f4f5";
const NECKLINE = "rgba(251, 191, 36, 0.9)";
const TARGET = "rgba(52, 211, 153, 0.9)";
const INVALIDATION = "rgba(252, 165, 165, 0.9)";
const LABEL = "#f4f4f5";
const BADGE_FILL = "rgba(19, 23, 34, 0.92)";
const BADGE_STROKE = "rgba(196, 181, 253, 0.85)";
const CONFIRM_PATH = "rgba(103, 232, 249, 0.92)";
const FUTURE_BARS = 12;

export const PATTERN_HIT_PX = 8;
export const PATTERN_BADGE_HEIGHT = 24;
export const PATTERN_BADGE_FONT = "14px ui-sans-serif, system-ui, sans-serif";

export type PatternBadgeBox = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
};

export type PatternHitLayout = {
  id: string;
  pattern: ChartPattern;
  badge: PatternBadgeBox | null;
  neckline: { x1: number; y1: number; x2: number; y2: number } | null;
  contour: Array<{ x: number; y: number }>;
  boundaries: Array<Array<{ x: number; y: number }>>;
  contractionArc: Array<{ x: number; y: number }>;
};

function xy(p: Projector, time: ChartPattern["contour"][number]["time"], price: number): { x: number; y: number } | null {
  const x = p.x(time);
  const y = p.y(price);
  if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function clipY(y: number, height: number): boolean {
  return y >= 0 && y <= height;
}

function badgeText(pattern: ChartPattern): string {
  return patternBadgeLabel(pattern);
}

function measureBadgeWidth(text: string): number {
  return Math.max(88, Math.round(text.length * 7.8 + 18));
}

function necklineSegment(pattern: ChartPattern, p: Projector): { x1: number; y1: number; x2: number; y2: number } | null {
  const neckStart = xy(p, pattern.neckline.start.time, pattern.neckline.start.price);
  const neckEndX = p.x(pattern.endTime) ?? p.width - 8;
  const neckEndY = p.y(pattern.neckline.end.price);
  if (!neckStart || neckEndY == null) return null;
  if (!clipY(neckStart.y, p.height) && !clipY(neckEndY, p.height)) return null;
  return {
    x1: neckStart.x,
    y1: neckStart.y,
    x2: Math.min(p.width - 4, Math.max(neckEndX, neckStart.x + 24)),
    y2: neckEndY,
  };
}

/** Pixel layout for badges and hit-testing. Uses price/time coordinates only. */
export function layoutPatternHits(patterns: readonly ChartPattern[], p: Projector): PatternHitLayout[] {
  const layouts: PatternHitLayout[] = [];
  for (const pattern of patterns) {
    const project = (points: readonly { time: ChartPattern["contour"][number]["time"]; price: number }[]) =>
      points.map((point) => xy(p, point.time, point.price)).filter((point): point is { x: number; y: number } => point != null);
    const contour = project(pattern.contour);
    const boundaries = (pattern.boundaries ?? []).map((line) => project(line)).filter((line) => line.length >= 2);
    const contractionArc = project(pattern.contractionArc ?? []);
    const neckline = necklineSegment(pattern, p);
    const text = badgeText(pattern);
    const width = measureBadgeWidth(text);
    const height = PATTERN_BADGE_HEIGHT;
    let badge: PatternBadgeBox | null = null;
    const plotRight = (p.plotWidth ?? p.width) - 8;
    const cupAnchor = pattern.kind === "cup-handle" ? pattern.pivots[1] : null;
    const cupXY = cupAnchor ? xy(p, cupAnchor.time, cupAnchor.price) : null;
    const anchorX = cupXY ? cupXY.x : neckline ? Math.min(neckline.x2, plotRight) : contour[contour.length - 1]?.x;
    const anchorY = cupXY ? cupXY.y : neckline ? neckline.y2 : contour[contour.length - 1]?.y;
    if (anchorX != null && anchorY != null && Number.isFinite(anchorX) && Number.isFinite(anchorY)) {
      const x = cupXY ? 12 : Math.max(8, Math.min(anchorX - width, plotRight - width));
      let y = cupXY ? p.height - height - 112 : anchorY - height - 6;
      if (y < 8) y = Math.min(p.height - height - 56, anchorY + 12);
      if (y + height > p.height - 56) y = Math.max(8, p.height - height - 56);
      badge = { id: pattern.id, x, y, width, height, text };
    }
    layouts.push({ id: pattern.id, pattern, badge, neckline, contour, boundaries, contractionArc });
  }
  return layouts;
}

function pointInBadge(x: number, y: number, badge: PatternBadgeBox): boolean {
  return x >= badge.x && x <= badge.x + badge.width && y >= badge.y && y <= badge.y + badge.height;
}

function nearPolyline(x: number, y: number, points: readonly { x: number; y: number }[], maxPx: number): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (distToSegment(x, y, a.x, a.y, b.x, b.y) <= maxPx) return true;
  }
  return false;
}

export function hitTestPatternLayouts(
  layouts: readonly PatternHitLayout[],
  x: number,
  y: number,
  maxPx = PATTERN_HIT_PX,
): PatternHitLayout | null {
  for (const layout of layouts) {
    if (layout.badge && pointInBadge(x, y, layout.badge)) return layout;
  }
  for (const layout of layouts) {
    if (layout.neckline && distToSegment(x, y, layout.neckline.x1, layout.neckline.y1, layout.neckline.x2, layout.neckline.y2) <= maxPx) {
      return layout;
    }
  }
  for (const layout of layouts) {
    if (nearPolyline(x, y, layout.contour, maxPx)) return layout;
    for (const line of layout.boundaries) {
      if (nearPolyline(x, y, line, maxPx)) return layout;
    }
    if (nearPolyline(x, y, layout.contractionArc, maxPx)) return layout;
  }
  return null;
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
  const plotRight = p.plotWidth ?? p.width;
  ctx.lineTo(Math.min(plotRight, x2), y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  const textX = Math.max(8, Math.min(x1, plotRight - 120));
  ctx.fillStyle = "rgba(19, 23, 34, 0.82)";
  const width = ctx.measureText(label).width;
  ctx.fillRect(textX - 2, y - 14, width + 6, 13);
  ctx.fillStyle = LABEL;
  ctx.fillText(label, textX, y - 3);
  ctx.restore();
}

function drawBadge(ctx: CanvasRenderingContext2D, badge: PatternBadgeBox) {
  ctx.save();
  ctx.fillStyle = BADGE_FILL;
  ctx.strokeStyle = BADGE_STROKE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(badge.x, badge.y, badge.width, badge.height, 4);
  else ctx.rect(badge.x, badge.y, badge.width, badge.height);
  ctx.fill();
  ctx.stroke();
  ctx.font = PATTERN_BADGE_FONT;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = LABEL;
  ctx.fillText(badge.text, badge.x + 8, badge.y + badge.height / 2 + 0.5);
  ctx.restore();
}

function strokeStraightContour(ctx: CanvasRenderingContext2D, contour: readonly { x: number; y: number }[]) {
  if (contour.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(contour[0]!.x, contour[0]!.y);
  for (let i = 1; i < contour.length; i++) {
    ctx.lineTo(contour[i]!.x, contour[i]!.y);
  }
  ctx.stroke();
}

/** Quadratic midpoint curve so cup, shoulder, and W/M contours read as rounded shapes. */
function strokeSmoothContour(ctx: CanvasRenderingContext2D, contour: readonly { x: number; y: number }[]) {
  if (contour.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(contour[0]!.x, contour[0]!.y);
  if (contour.length === 2) {
    ctx.lineTo(contour[1]!.x, contour[1]!.y);
  } else {
    for (let i = 1; i < contour.length - 1; i++) {
      const current = contour[i]!;
      const next = contour[i + 1]!;
      ctx.quadraticCurveTo(current.x, current.y, (current.x + next.x) / 2, (current.y + next.y) / 2);
    }
    const last = contour[contour.length - 1]!;
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
}

export type PatternProjection = {
  confirm: Array<{ time: ChartTime; price: number }>;
  invalidation: { from: ChartTime; to: ChartTime; price: number };
};

/** Future confirmation path and invalidation rail. Canvas-only, so price autoscale stays on the candles. */
export function patternFutureProjection(
  pattern: ChartPattern,
  lastTime: ChartTime,
  lastClose: number,
  interval: ChartInterval,
): PatternProjection | null {
  if (patternIsHistorical(pattern)) return null;
  if (pattern.status !== "developing" && pattern.status !== "forming" && pattern.status !== "triggered") return null;
  const future = timeBarsAhead(lastTime, interval, FUTURE_BARS);
  if (future == null) return null;
  const mid = timeBarsAhead(lastTime, interval, Math.max(3, Math.round(FUTURE_BARS / 2))) ?? future;
  const confirm: Array<{ time: ChartTime; price: number }> = [{ time: lastTime, price: lastClose }];
  if (pattern.status !== "triggered") {
    confirm.push({ time: mid, price: pattern.breakout });
  }
  confirm.push({ time: future, price: pattern.target });
  return {
    confirm,
    invalidation: { from: lastTime, to: future, price: pattern.invalidation },
  };
}

function clipPoint(
  point: { x: number; y: number } | null,
  plotRight: number,
  height: number,
): { x: number; y: number } | null {
  if (!point) return null;
  return {
    x: Math.max(0, Math.min(plotRight, point.x)),
    y: Math.max(0, Math.min(height, point.y)),
  };
}

function drawFutureProjections(
  ctx: CanvasRenderingContext2D,
  pattern: ChartPattern,
  p: Projector,
  lastTime: ChartTime | undefined,
  lastClose: number | undefined,
  interval: ChartInterval | undefined,
) {
  if (lastTime == null || lastClose == null || !interval) return;
  const projection = patternFutureProjection(pattern, lastTime, lastClose, interval);
  if (!projection) return;
  const plotRight = (p.plotWidth ?? p.width) - 4;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, plotRight, p.height);
  ctx.clip();
  ctx.strokeStyle = CONFIRM_PATH;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  let started = false;
  for (const point of projection.confirm) {
    const xyPoint = clipPoint(xy(p, point.time, point.price), plotRight, p.height);
    if (!xyPoint) continue;
    if (!started) {
      ctx.moveTo(xyPoint.x, xyPoint.y);
      started = true;
    } else {
      ctx.lineTo(xyPoint.x, xyPoint.y);
    }
  }
  if (started) ctx.stroke();
  const invFrom = clipPoint(xy(p, projection.invalidation.from, projection.invalidation.price), plotRight, p.height);
  const invTo = clipPoint(xy(p, projection.invalidation.to, projection.invalidation.price), plotRight, p.height);
  if (invFrom && invTo) {
    ctx.strokeStyle = INVALIDATION;
    ctx.beginPath();
    ctx.moveTo(invFrom.x, invFrom.y);
    ctx.lineTo(invTo.x, invTo.y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Canvas overlay. Uses price/time coordinates only, so Lightweight Charts autoscale stays on the candles. */
export type CupCalloutBox = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  detail: string;
};

function formatCalloutDate(time: ChartTime): string {
  const iso = typeof time === "number" ? new Date((time < 1e12 ? time * 1000 : time)).toISOString().slice(0, 10) : String(time).slice(0, 10);
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${d}, ${y}`;
}

function clampBox(
  box: { x: number; y: number; width: number; height: number },
  plotRight: number,
  height: number,
): { x: number; y: number } {
  return {
    x: Math.max(8, Math.min(box.x, plotRight - box.width - 8)),
    y: Math.max(8, Math.min(box.y, height - box.height - 48)),
  };
}

function boxesOverlap(a: CupCalloutBox, b: CupCalloutBox): boolean {
  return a.x < b.x + b.width + 4 && a.x + a.width + 4 > b.x && a.y < b.y + b.height + 4 && a.y + a.height + 4 > b.y;
}

/** Place the four Cup & Handle callouts inside the plot, preferring space away from the candles. */
export function layoutCupHandleCallouts(
  pattern: ChartPattern,
  p: Projector,
): CupCalloutBox[] {
  const meta = pattern.cupHandle;
  const left = pattern.pivots[0];
  const cup = pattern.pivots[1];
  const right = pattern.pivots[2];
  const handle = pattern.pivots[3];
  if (!left || !cup || !right || !handle) return [];
  const plotRight = (p.plotWidth ?? p.width) - 4;
  const specs: Array<{
    id: string;
    time: ChartTime;
    price: number;
    title: string;
    detail: string;
    preferAbove: boolean;
  }> = [
    {
      id: "left-rim",
      time: left.time,
      price: left.price,
      title: "Left rim",
      detail: `${formatCalloutDate(meta?.leftRim.time ?? left.time)}  $${(meta?.leftRim.price ?? left.price).toFixed(2)}`,
      preferAbove: true,
    },
    {
      id: "cup-low",
      time: cup.time,
      price: cup.price,
      title: "Cup low",
      detail: `${formatCalloutDate(meta?.cupLow.time ?? cup.time)}  $${(meta?.cupLow.price ?? cup.price).toFixed(2)}  ${(
        (meta?.cupLow.depthPct ?? (pattern.breakout - cup.price) / Math.max(pattern.breakout, 1e-9)) * 100
      ).toFixed(1)}%`,
      preferAbove: false,
    },
    {
      id: "right-rim",
      time: right.time,
      price: right.price,
      title: "Right rim",
      detail: `${formatCalloutDate(meta?.rightRim.time ?? right.time)}  $${(meta?.rightRim.price ?? right.price).toFixed(2)}`,
      preferAbove: true,
    },
    {
      id: "handle-low",
      time: handle.time,
      price: handle.price,
      title: "Handle low",
      detail: `${formatCalloutDate(meta?.handleLow.time ?? handle.time)}  $${(meta?.handleLow.price ?? handle.price).toFixed(2)}  ${(
        (meta?.handleLow.pullbackPct ?? (right.price - handle.price) / Math.max(right.price, 1e-9)) * 100
      ).toFixed(1)}%`,
      preferAbove: false,
    },
  ];
  const placed: CupCalloutBox[] = [];
  for (const spec of specs) {
    const anchor = xy(p, spec.time, spec.price);
    if (!anchor) continue;
    const width = Math.max(118, Math.round(spec.detail.length * 6.1 + 16));
    const height = 32;
    let x = anchor.x - width / 2;
    const nearTop = anchor.y < height + 18;
    const placeAbove = spec.id === "right-rim" ? false : spec.preferAbove && !nearTop;
    if (spec.id === "right-rim") x = anchor.x - width - 8;
    let y = placeAbove ? anchor.y - height - 10 : anchor.y + 10;
    const clamped = clampBox({ x, y, width, height }, plotRight, p.height);
    x = clamped.x;
    y = clamped.y;
    let box: CupCalloutBox = { id: spec.id, x, y, width, height, title: spec.title, detail: spec.detail };
    for (const other of placed) {
      if (!boxesOverlap(box, other)) continue;
      const flippedY = spec.preferAbove ? anchor.y + 10 : anchor.y - height - 10;
      const flipped = clampBox({ x, y: flippedY, width, height }, plotRight, p.height);
      box = { ...box, x: flipped.x, y: flipped.y };
      if (boxesOverlap(box, other)) {
        const shifted = clampBox({ x: other.x + other.width + 6, y: box.y, width, height }, plotRight, p.height);
        box = { ...box, x: shifted.x, y: shifted.y };
      }
    }
    placed.push(box);
  }
  return placed;
}

function splitCupContours(pattern: ChartPattern, contour: Array<{ x: number; y: number }>, p: Projector) {
  const right = pattern.pivots[2];
  const handle = pattern.pivots[3];
  if (!right || contour.length < 2) return { cup: contour, handle: [] as Array<{ x: number; y: number }> };
  const rightX = p.x(right.time);
  if (rightX == null) return { cup: contour, handle: [] as Array<{ x: number; y: number }> };
  let split = contour.findIndex((point) => point.x >= rightX - 1);
  if (split < 1) split = Math.max(1, Math.round(contour.length * 0.7));
  const cup = contour.slice(0, split + 1);
  const handlePts = contour.slice(split);
  if (handle && handlePts.length < 2) {
    const handleXY = xy(p, handle.time, handle.price);
    if (handleXY) handlePts.push(handleXY);
  }
  return { cup, handle: handlePts };
}

function drawCupCallout(ctx: CanvasRenderingContext2D, box: CupCalloutBox) {
  ctx.save();
  ctx.fillStyle = CUP_CALLOUT_FILL;
  ctx.strokeStyle = CUP_GOLD;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(box.x, box.y, box.width, box.height, 4);
  else ctx.rect(box.x, box.y, box.width, box.height);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = CUP_GOLD;
  ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(box.title, box.x + 6, box.y + 4);
  ctx.fillStyle = CUP_CALLOUT_TEXT;
  ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(box.detail, box.x + 6, box.y + 16);
  ctx.restore();
}

function drawCupHandleOverlay(
  ctx: CanvasRenderingContext2D,
  pattern: ChartPattern,
  layout: PatternHitLayout,
  p: Projector,
  compact: boolean,
) {
  const { cup, handle } = splitCupContours(pattern, layout.contour, p);
  ctx.save();
  ctx.strokeStyle = CUP_GOLD;
  ctx.lineWidth = 2.75;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash([]);
  if (cup.length >= 2) strokeSmoothContour(ctx, cup);
  ctx.strokeStyle = CUP_GOLD_SOFT;
  ctx.setLineDash([7, 5]);
  if (handle.length >= 2) strokeSmoothContour(ctx, handle);
  ctx.restore();

  if (layout.neckline) {
    ctx.save();
    ctx.strokeStyle = CUP_GOLD;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(layout.neckline.x1, layout.neckline.y1);
    ctx.lineTo(layout.neckline.x2, layout.neckline.y2);
    ctx.stroke();
    ctx.restore();
  }

  const cupMid = cup[Math.floor(cup.length / 2)];
  const handleMid = handle[Math.floor(handle.length / 2)];
  ctx.save();
  ctx.fillStyle = CUP_GOLD;
  ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  if (cupMid) ctx.fillText("CUP", cupMid.x, cupMid.y - 8);
  if (handleMid) ctx.fillText("HANDLE", handleMid.x, handleMid.y - 8);
  ctx.restore();

  if (!compact) {
    for (const box of layoutCupHandleCallouts(pattern, p)) drawCupCallout(ctx, box);
  }

  const left = pattern.pivots[0];
  const plotRight = (p.plotWidth ?? p.width) - 8;
  const x1 = left ? p.x(left.time) : layout.contour[0]?.x;
  const x2 = p.x(pattern.endTime) ?? plotRight;
  if (x1 != null && x2 != null) {
    const y = Math.max(28, p.height - 42);
    const leftX = Math.max(8, Math.min(x1, x2));
    const rightX = Math.min(plotRight, Math.max(x1, x2));
    ctx.save();
    ctx.strokeStyle = CUP_GOLD_SOFT;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(leftX, y - 6);
    ctx.lineTo(leftX, y);
    ctx.lineTo(rightX, y);
    ctx.lineTo(rightX, y - 6);
    ctx.stroke();
    const label = pattern.cupHandle?.baseDuration.label ?? "Base forming";
    ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
    const textW = ctx.measureText(label).width;
    const pillW = Math.min(plotRight - 16, textW + 16);
    const pillX = Math.max(8, Math.min((leftX + rightX) / 2 - pillW / 2, plotRight - pillW - 4));
    ctx.fillStyle = CUP_CALLOUT_FILL;
    ctx.strokeStyle = CUP_GOLD;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(pillX, y - 20, pillW, 16, 8);
    else ctx.rect(pillX, y - 20, pillW, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = CUP_CALLOUT_TEXT;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, pillX + pillW / 2, y - 12, pillW - 8);
    ctx.restore();
  }
}

export function paintPatterns(
  ctx: CanvasRenderingContext2D,
  patterns: readonly ChartPattern[],
  p: Projector,
  opts: { lastTime?: ChartTime; lastClose?: number; interval?: ChartInterval; badges?: boolean; compact?: boolean } = {},
) {
  if (!patterns.length) return;
  const layouts = layoutPatternHits(patterns, p);
  for (const layout of layouts) {
    const pattern = layout.pattern;
    const contour = layout.contour;
    const historical = patternIsHistorical(pattern);
    ctx.save();
    ctx.globalAlpha = historical ? 0.62 : 1;
    const straight = pattern.drawStyle === "straight" || isStraightEdgedPattern(pattern.kind);
    if (pattern.kind === "cup-handle") {
      drawCupHandleOverlay(ctx, pattern, layout, p, Boolean(opts.compact));
    } else if (straight && layout.boundaries.length > 0) {
      ctx.save();
      ctx.strokeStyle = CONTOUR;
      ctx.lineWidth = 2.25;
      ctx.setLineDash([]);
      ctx.lineJoin = "miter";
      ctx.lineCap = "butt";
      for (const line of layout.boundaries) strokeStraightContour(ctx, line);
      ctx.restore();
      if (layout.contractionArc.length >= 2) {
        ctx.save();
        ctx.strokeStyle = CONTOUR;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        strokeSmoothContour(ctx, layout.contractionArc);
        ctx.restore();
      }
    } else if (contour.length >= 2) {
      ctx.save();
      ctx.strokeStyle = CONTOUR;
      ctx.lineWidth = 2.25;
      ctx.setLineDash([]);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      if (straight) strokeStraightContour(ctx, contour);
      else strokeSmoothContour(ctx, contour);
      ctx.restore();
    }

    if (layout.neckline && pattern.kind !== "cup-handle") {
      ctx.save();
      ctx.strokeStyle = NECKLINE;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(layout.neckline.x1, layout.neckline.y1);
      ctx.lineTo(layout.neckline.x2, layout.neckline.y2);
      ctx.stroke();
      ctx.restore();
    }

    const plotRight = (p.plotWidth ?? p.width) - 8;
    const left = Math.max(8, contour[0]?.x ?? 8);
    const right = Math.min(plotRight, Math.max(left + 48, (p.x(pattern.endTime) ?? plotRight) + 28));
    const targetLabel = pattern.targetReached
      ? patternTargetText(pattern)
      : `Target $${pattern.target.toFixed(2)} (${pattern.targetPct >= 0 ? "+" : ""}${pattern.targetPct.toFixed(1)}%)`;
    drawDashedLevel(ctx, p, pattern.target, left, right, TARGET, targetLabel);
    drawDashedLevel(ctx, p, pattern.invalidation, left, right, INVALIDATION, `Inv $${pattern.invalidation.toFixed(2)}`);
    if (!historical) drawFutureProjections(ctx, pattern, p, opts.lastTime, opts.lastClose, opts.interval);
    ctx.restore();
    if (opts.badges !== false && layout.badge) drawBadge(ctx, layout.badge);
  }
}
