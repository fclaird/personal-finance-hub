import { distToSegment } from "@/lib/charts/drawings";
import { formatPx } from "@/lib/charts/format";
import { timeBarsAhead } from "@/lib/charts/futureDraw";
import { formatPatternDate } from "@/lib/charts/patternHelp";
import {
  isStraightEdgedPattern,
  patternBadgeLabel,
  patternIsHistorical,
  patternLabel,
  patternTargetText,
  type ChartPattern,
} from "@/lib/charts/patterns";
import type { ChartInterval, ChartTime } from "@/lib/charts/types";
import type { Projector } from "@/app/components/tvchart/paintOverlay";

const CONTOUR = "rgba(196, 181, 253, 0.88)";
const CUP_GOLD = "rgba(245, 197, 66, 0.96)";
const CUP_GOLD_SOFT = "rgba(245, 197, 66, 0.82)";
const NECKLINE = "rgba(251, 191, 36, 0.9)";
const TARGET = "rgba(52, 211, 153, 0.9)";
const INVALIDATION = "rgba(252, 165, 165, 0.9)";
const LABEL = "#f4f4f5";
const BADGE_FILL = "rgba(19, 23, 34, 0.92)";
const BADGE_STROKE = "rgba(196, 181, 253, 0.85)";
const CONFIRM_PATH = "rgba(103, 232, 249, 0.92)";
const FILL = "rgba(196, 181, 253, 0.16)";
const FORMING_LEG = "rgba(253, 224, 71, 0.98)";
const CALLOUT_FILL = "rgba(19, 23, 34, 0.94)";
const CALLOUT_STROKE = "rgba(251, 191, 36, 0.95)";
const FUTURE_BARS = 12;

export const PATTERN_HIT_PX = 8;
export const PATTERN_BADGE_HEIGHT = 24;
export const PATTERN_BADGE_FONT = "14px ui-sans-serif, system-ui, sans-serif";
export const PATTERN_CALLOUT_FONT = "11px ui-sans-serif, system-ui, sans-serif";

export type PatternPaintVariant = "desktop" | "phone";

export type PatternBadgeBox = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
};

export type PatternCalloutBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  lines: string[];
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

export type PatternCalloutSpec = {
  time: ChartTime;
  price: number;
  lines: string[];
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
  const plotRight = (p.plotWidth ?? p.width) - 4;
  const shoulders = pattern.kind === "head-shoulders" || pattern.kind === "inverse-head-shoulders";
  const neckEndX = shoulders ? plotRight : (p.x(pattern.endTime) ?? plotRight);
  const neckEndY = shoulders ? (p.y(pattern.breakout) ?? p.y(pattern.neckline.end.price)) : p.y(pattern.neckline.end.price);
  if (!neckStart || neckEndY == null) return null;
  if (!clipY(neckStart.y, p.height) && !clipY(neckEndY, p.height)) return null;
  return {
    x1: neckStart.x,
    y1: neckStart.y,
    x2: Math.min(plotRight, Math.max(neckEndX, neckStart.x + 24)),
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
    const cupBadge = pattern.kind === "cup-handle";
    const anchorX = neckline ? Math.min(neckline.x2, plotRight) : contour[contour.length - 1]?.x;
    const anchorY = neckline ? neckline.y2 : contour[contour.length - 1]?.y;
    if (cupBadge) {
      badge = { id: pattern.id, x: 12, y: Math.max(8, p.height - height - 112), width, height, text };
    } else if (anchorX != null && anchorY != null && Number.isFinite(anchorX) && Number.isFinite(anchorY)) {
      const x = Math.max(8, Math.min(anchorX - width, plotRight - width));
      let y = anchorY - height - 6;
      if (y < 8) y = Math.min(p.height - height - 8, anchorY + 8);
      if (y + height > p.height - 8) y = Math.max(8, p.height - height - 8);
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

function pctLabel(part: number, whole: number): string | null {
  if (!(whole > 0) || !Number.isFinite(part)) return null;
  return `${((part / whole) * 100).toFixed(1)}%`;
}

function calloutLines(title: string, time: ChartTime, price: number, metric?: string | null): string[] {
  const lines = [title, `${formatPatternDate(time)}  $${formatPx(price)}`];
  if (metric) lines.push(metric);
  return lines;
}

function calloutAnchorKey(time: ChartTime, price: number): string {
  return `${String(time)}:${price.toFixed(4)}`;
}

function mergeCalloutTitle(existing: string, incoming: string): string {
  const parts = [...existing.split(" · "), ...incoming.split(" · ")].map((part) => part.trim()).filter(Boolean);
  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.includes(part)) unique.push(part);
  }
  unique.sort((a, b) => {
    const aStep = /^T\d+$/.test(a) ? 0 : 1;
    const bStep = /^T\d+$/.test(b) ? 0 : 1;
    return aStep - bStep;
  });
  return unique.join(" · ");
}

/** Collapse stacked callouts that share the same pivot time and price. */
export function dedupeCalloutSpecs(specs: readonly PatternCalloutSpec[]): PatternCalloutSpec[] {
  const merged = new Map<string, PatternCalloutSpec>();
  for (const spec of specs) {
    const key = calloutAnchorKey(spec.time, spec.price);
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { time: spec.time, price: spec.price, lines: [...spec.lines] });
      continue;
    }
    const title = mergeCalloutTitle(existing.lines[0] ?? "", spec.lines[0] ?? "");
    const rest: string[] = [];
    for (const line of [...existing.lines.slice(1), ...spec.lines.slice(1)]) {
      if (!rest.includes(line)) rest.push(line);
    }
    merged.set(key, { time: spec.time, price: spec.price, lines: [title, ...rest] });
  }
  return [...merged.values()];
}

export function patternCalloutSpecs(pattern: ChartPattern): PatternCalloutSpec[] {
  const specs: PatternCalloutSpec[] = [];
  const push = (title: string, time: ChartTime | undefined, price: number | undefined, metric?: string | null) => {
    if (time == null || price == null || !Number.isFinite(price)) return;
    specs.push({ time, price, lines: calloutLines(title, time, price, metric) });
  };

  if (pattern.kind === "double-bottom" || pattern.kind === "double-top") {
    const first = pattern.pivots[0];
    const neck = pattern.pivots[1];
    const second = pattern.pivots[2];
    const peak = first && second ? (pattern.kind === "double-bottom" ? Math.min(first.price, second.price) : Math.max(first.price, second.price)) : first?.price;
    const depth = peak && neck ? pctLabel(Math.abs(peak - neck.price), peak) : null;
    push("Extreme 1", first?.time, first?.price);
    push(pattern.kind === "double-bottom" ? "Peak / Neckline" : "Trough / Neckline", neck?.time, neck?.price, depth ? `Depth ${depth}` : null);
    push("Extreme 2", second?.time, second?.price);
    return dedupeCalloutSpecs(specs);
  }

  if (pattern.kind === "head-shoulders" || pattern.kind === "inverse-head-shoulders") {
    push("Left Shoulder", pattern.pivots[0]?.time, pattern.pivots[0]?.price);
    push("Head", pattern.pivots[2]?.time, pattern.pivots[2]?.price);
    push("Right Shoulder", pattern.pivots[4]?.time, pattern.pivots[4]?.price);
    push("Neckline", pattern.pivots[1]?.time ?? pattern.neckline.start.time, pattern.pivots[1]?.price ?? pattern.neckline.start.price);
    return dedupeCalloutSpecs(specs);
  }

  if (
    pattern.kind === "ascending-triangle" ||
    pattern.kind === "descending-triangle" ||
    pattern.kind === "symmetrical-triangle"
  ) {
    const highs = pattern.pivots.filter((pivot) => pivot.kind === "high");
    const lows = pattern.pivots.filter((pivot) => pivot.kind === "low");
    push("First resistance", highs[0]?.time, highs[0]?.price);
    push("Last resistance", highs[highs.length - 1]?.time, highs[highs.length - 1]?.price);
    push("First support", lows[0]?.time, lows[0]?.price);
    push("Last support", lows[lows.length - 1]?.time, lows[lows.length - 1]?.price);
    const steps = pattern.kind === "ascending-triangle" ? lows : pattern.kind === "descending-triangle" ? highs : [...highs, ...lows].sort((a, b) => a.index - b.index);
    steps.slice(0, 3).forEach((pivot, index) => {
      const prev = steps[index - 1];
      const contraction = prev ? pctLabel(Math.abs(prev.price - pivot.price), Math.max(prev.price, pivot.price)) : null;
      push(`T${index + 1}`, pivot.time, pivot.price, contraction ? `Contraction ${contraction}` : null);
    });
    const lastHigh = highs[highs.length - 1];
    const lastLow = lows[lows.length - 1];
    if (lastHigh && lastLow) {
      push("Apex", lastHigh.time > lastLow.time ? lastHigh.time : lastLow.time, (lastHigh.price + lastLow.price) / 2);
    }
    return dedupeCalloutSpecs(specs);
  }

  if (pattern.kind === "bull-flag" || pattern.kind === "bear-flag") {
    const poleStart = pattern.pivots[0];
    const poleEnd = pattern.pivots[1];
    const flagHigh = pattern.pivots[2];
    const flagLow = pattern.pivots[3];
    const retrace =
      poleStart && poleEnd && flagHigh && flagLow
        ? pctLabel(
            pattern.kind === "bull-flag" ? poleEnd.price - flagLow.price : flagHigh.price - poleEnd.price,
            Math.abs(poleEnd.price - poleStart.price),
          )
        : null;
    push("Pole start", poleStart?.time, poleStart?.price);
    push(pattern.kind === "bull-flag" ? "Pole top" : "Pole bottom", poleEnd?.time, poleEnd?.price);
    push("Flag high", flagHigh?.time, flagHigh?.price);
    push("Flag low", flagLow?.time, flagLow?.price, retrace ? `Retrace ${retrace}` : null);
    return dedupeCalloutSpecs(specs);
  }

  if (pattern.kind === "cup-handle") {
    const left = pattern.pivots[0];
    const cup = pattern.pivots[1];
    const right = pattern.pivots[2];
    const handle = pattern.pivots[3];
    const meta = pattern.cupHandle;
    const depth = meta ? `${(meta.cupLow.depthPct * 100).toFixed(1)}%` : cup && pattern.breakout > 0 ? pctLabel(pattern.breakout - cup.price, pattern.breakout) : null;
    const pullback = meta
      ? `${(meta.handleLow.pullbackPct * 100).toFixed(1)}%`
      : handle && right && right.price > 0
        ? pctLabel(right.price - handle.price, right.price)
        : null;
    push("Left rim", left?.time, meta?.leftRim.price ?? left?.price);
    push("Cup low", cup?.time, meta?.cupLow.price ?? cup?.price, depth ? `Depth ${depth}` : null);
    push("Right rim", right?.time, meta?.rightRim.price ?? right?.price);
    push("Handle low", handle?.time, meta?.handleLow.price ?? handle?.price, pullback ? `Pullback ${pullback}` : null);
    if (meta) {
      const stamp = (title: string, time: ChartTime, price: number, metric?: string | null) => {
        const spec = specs.find((item) => item.lines[0] === title);
        if (!spec) return;
        spec.lines = calloutLines(title, time, price, metric);
      };
      stamp("Left rim", meta.leftRim.time, meta.leftRim.price);
      stamp("Cup low", meta.cupLow.time, meta.cupLow.price, depth ? `Depth ${depth}` : null);
      stamp("Right rim", meta.rightRim.time, meta.rightRim.price);
      stamp("Handle low", meta.handleLow.time, meta.handleLow.price, pullback ? `Pullback ${pullback}` : null);
    }
    return dedupeCalloutSpecs(specs);
  }

  if (pattern.kind === "flat-base") {
    const highs = pattern.pivots.filter((pivot) => pivot.kind === "high");
    const lows = pattern.pivots.filter((pivot) => pivot.kind === "low");
    const ceiling = highs[0] ?? pattern.pivots[0];
    const floor = lows[0] ?? pattern.pivots[1];
    push("Ceiling", ceiling?.time, ceiling?.price);
    push("Floor", floor?.time, floor?.price);
    push("First touch", pattern.pivots[0]?.time, pattern.pivots[0]?.price);
    push("Last touch", pattern.pivots[pattern.pivots.length - 1]?.time, pattern.pivots[pattern.pivots.length - 1]?.price);
    return dedupeCalloutSpecs(specs);
  }

  return dedupeCalloutSpecs(specs);
}

export function measureCalloutBox(lines: readonly string[]): { width: number; height: number } {
  const width = Math.max(92, Math.round(Math.max(...lines.map((line) => line.length), 8) * 6.2 + 14));
  const height = 8 + lines.length * 13;
  return { width, height };
}

function boxesOverlap(a: PatternCalloutBox, b: PatternCalloutBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export const PATTERN_CALLOUT_TOP_RESERVE = 52;
export const PATTERN_CALLOUT_BOTTOM_RESERVE = 40;

export type CalloutClampOptions = {
  edge?: number;
  topReserve?: number;
  bottomReserve?: number;
  reserved?: Array<{ x: number; y: number; width: number; height: number }>;
};

function clampCalloutCoord(value: number, min: number, max: number): number {
  return Math.min(Math.max(min, value), Math.max(min, max));
}

function calloutHitsReserved(
  box: PatternCalloutBox,
  reserved: ReadonlyArray<{ x: number; y: number; width: number; height: number }>,
): boolean {
  return reserved.some((other) =>
    boxesOverlap(box, { x: other.x, y: other.y, width: other.width, height: other.height, lines: [] }),
  );
}

/** Keep gold callout boxes inside the plot, off each other, and out of the readout/duration reserves. */
export function clampCalloutBoxes(
  boxes: PatternCalloutBox[],
  viewport: { width: number; height: number },
  edgeOrOptions: number | CalloutClampOptions = 6,
): PatternCalloutBox[] {
  const options = typeof edgeOrOptions === "number" ? { edge: edgeOrOptions } : edgeOrOptions;
  const edge = options.edge ?? 6;
  const top = Math.max(edge, options.topReserve ?? edge);
  const bottom = Math.max(edge, options.bottomReserve ?? edge);
  const reserved = options.reserved ?? [];
  const placed: PatternCalloutBox[] = [];
  const maxX = (box: PatternCalloutBox) => viewport.width - box.width - edge;
  const maxY = (box: PatternCalloutBox) => viewport.height - box.height - bottom;

  for (const box of boxes) {
    const tryPlace = (x: number, y: number): PatternCalloutBox | null => {
      const next = {
        ...box,
        x: clampCalloutCoord(x, edge, maxX(box)),
        y: clampCalloutCoord(y, top, maxY(box)),
      };
      if (placed.some((other) => boxesOverlap(next, other))) return null;
      if (calloutHitsReserved(next, reserved)) return null;
      return next;
    };

    let chosen = tryPlace(box.x, box.y);
    if (!chosen) {
      const stepY = box.height + 4;
      const stepX = Math.max(12, Math.round(box.width / 3));
      outer: for (let ring = 1; ring <= 16 && !chosen; ring++) {
        for (const dir of [1, -1]) {
          chosen = tryPlace(box.x, box.y + dir * ring * stepY);
          if (chosen) break outer;
        }
        for (const dir of [1, -1]) {
          chosen = tryPlace(box.x + dir * ring * stepX, box.y);
          if (chosen) break outer;
        }
        chosen = tryPlace(box.x + ring * stepX, box.y + ring * stepY);
      }
    }
    if (chosen) placed.push(chosen);
  }
  return placed;
}

export function calloutBox(
  ctx: CanvasRenderingContext2D,
  box: PatternCalloutBox,
): void {
  ctx.save();
  ctx.fillStyle = CALLOUT_FILL;
  ctx.strokeStyle = CALLOUT_STROKE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(box.x, box.y, box.width, box.height, 4);
  else ctx.rect(box.x, box.y, box.width, box.height);
  ctx.fill();
  ctx.stroke();
  ctx.font = PATTERN_CALLOUT_FONT;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  box.lines.forEach((line, index) => {
    ctx.fillStyle = index === 0 ? "#fde68a" : LABEL;
    ctx.fillText(line, box.x + 6, box.y + 4 + index * 13);
  });
  ctx.restore();
}

export function formationDurationLabel(
  pattern: Pick<ChartPattern, "kind" | "interval" | "startIndex" | "endIndex" | "startTime" | "endTime" | "cupHandle">,
): string {
  if (pattern.cupHandle?.baseDuration.label) return pattern.cupHandle.baseDuration.label;
  const bars = Math.max(1, pattern.endIndex - pattern.startIndex + 1);
  const weeks = pattern.interval === "1wk" ? bars : Math.max(1, Math.round(bars / 5));
  const span = weeks >= 9 ? `~${Math.max(1, Math.round(weeks / 4.3))} mo` : `~${weeks} wk`;
  return `Formation: ${span} · ${formatPatternDate(pattern.startTime)} – ${formatPatternDate(pattern.endTime)}`;
}

export function durationBracket(
  ctx: CanvasRenderingContext2D,
  left: number,
  right: number,
  y: number,
  label: string,
  compact = false,
): void {
  const x1 = Math.min(left, right);
  const x2 = Math.max(left, right);
  ctx.save();
  ctx.strokeStyle = "rgba(253, 224, 71, 0.9)";
  ctx.fillStyle = LABEL;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x1, y - 6);
  ctx.lineTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.lineTo(x2, y - 6);
  ctx.stroke();
  ctx.font = compact ? "10px ui-sans-serif, system-ui, sans-serif" : "11px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const text = compact ? label.replace("Formation: ", "") : label;
  ctx.fillText(text, (x1 + x2) / 2, y + 3);
  ctx.restore();
}

function interiorPolygon(layout: PatternHitLayout): Array<{ x: number; y: number }> {
  if (layout.boundaries.length >= 2) {
    const flag = layout.pattern.kind === "bull-flag" || layout.pattern.kind === "bear-flag";
    const upper = layout.boundaries[flag ? 1 : 0] ?? layout.boundaries[0]!;
    const lower = layout.boundaries[flag ? 2 : 1] ?? layout.boundaries[1]!;
    return [...upper, ...[...lower].reverse()];
  }
  if (layout.contour.length >= 3 && layout.neckline) {
    return [
      ...layout.contour,
      { x: layout.neckline.x2, y: layout.neckline.y2 },
      { x: layout.neckline.x1, y: layout.neckline.y1 },
    ];
  }
  if (layout.contour.length >= 3) return layout.contour;
  return [];
}

export function fillPatternInterior(ctx: CanvasRenderingContext2D, points: readonly { x: number; y: number }[]): void {
  if (points.length < 3) return;
  ctx.save();
  ctx.fillStyle = FILL;
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i]!.x, points[i]!.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function highlightFormingFinalSegment(
  ctx: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[],
): void {
  if (points.length < 2) return;
  const a = points[points.length - 2]!;
  const b = points[points.length - 1]!;
  ctx.save();
  ctx.strokeStyle = FORMING_LEG;
  ctx.lineWidth = 3.25;
  ctx.setLineDash([]);
  ctx.lineJoin = "miter";
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.restore();
}

function formingHighlightPoints(layout: PatternHitLayout): Array<{ x: number; y: number }> {
  if (layout.boundaries.length > 0) {
    const last = layout.boundaries[layout.boundaries.length - 1]!;
    if (last.length >= 2) return last;
  }
  return layout.contour;
}

function drawInlineName(
  ctx: CanvasRenderingContext2D,
  pattern: ChartPattern,
  x: number,
  y: number,
): void {
  ctx.save();
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = "rgba(19, 23, 34, 0.82)";
  const text = patternLabel(pattern.kind);
  const width = ctx.measureText(text).width;
  ctx.fillRect(x - 2, y - 14, width + 6, 13);
  ctx.fillStyle = "#fde68a";
  ctx.fillText(text, x, y - 2);
  ctx.restore();
}

export function layoutPatternCallouts(
  pattern: ChartPattern,
  p: Projector,
  showCallouts = true,
): PatternCalloutBox[] {
  if (!showCallouts) return [];
  const boxes: PatternCalloutBox[] = [];
  for (const spec of patternCalloutSpecs(pattern)) {
    const point = xy(p, spec.time, spec.price);
    if (!point) continue;
    const size = measureCalloutBox(spec.lines);
    boxes.push({
      x: point.x + 8,
      y: point.y - size.height - 8,
      width: size.width,
      height: size.height,
      lines: spec.lines,
    });
  }
  return clampCalloutBoxes(boxes, { width: p.plotWidth ?? p.width, height: p.height }, {
    topReserve: PATTERN_CALLOUT_TOP_RESERVE,
    bottomReserve: PATTERN_CALLOUT_BOTTOM_RESERVE,
  });
}

function layoutCallouts(pattern: ChartPattern, p: Projector, showCallouts = true): PatternCalloutBox[] {
  return layoutPatternCallouts(pattern, p, showCallouts);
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

function paintCupHandle(
  ctx: CanvasRenderingContext2D,
  layout: PatternHitLayout,
  p: Projector,
  opts: {
    lastTime?: ChartTime;
    lastClose?: number;
    interval?: ChartInterval;
    badges?: boolean;
    variant?: PatternPaintVariant;
    showCallouts?: boolean;
  },
) {
  const pattern = layout.pattern;
  const contour = layout.contour;
  const historical = patternIsHistorical(pattern);
  const phone = opts.variant === "phone";
  const { cup, handle } = splitCupContours(pattern, contour, p);
  ctx.save();
  ctx.globalAlpha = historical ? 0.62 : 1;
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

  const plotRight = (p.plotWidth ?? p.width) - 8;
  const left = Math.max(8, contour[0]?.x ?? 8);
  const right = Math.min(plotRight, Math.max(left + 48, (p.x(pattern.endTime) ?? plotRight) + 28));
  const targetLabel = pattern.targetReached
    ? patternTargetText(pattern)
    : `Target $${pattern.target.toFixed(2)} (${pattern.targetPct >= 0 ? "+" : ""}${pattern.targetPct.toFixed(1)}%)`;
  drawDashedLevel(ctx, p, pattern.target, left, right, TARGET, targetLabel);
  drawDashedLevel(ctx, p, pattern.invalidation, left, right, INVALIDATION, `Inv $${pattern.invalidation.toFixed(2)}`);
  if (!historical) drawFutureProjections(ctx, pattern, p, opts.lastTime, opts.lastClose, opts.interval);
  durationBracket(ctx, left, right, Math.max(28, p.height - 42), formationDurationLabel(pattern), phone);
  if (!phone && opts.showCallouts !== false) {
    for (const box of layoutPatternCallouts(pattern, p, true)) calloutBox(ctx, box);
  }
  ctx.restore();
  if (!phone && opts.badges !== false && layout.badge) drawBadge(ctx, layout.badge);
}

/** Cup callout boxes for tests and phone detail checks. Desktop paint uses the same specs. */
export function layoutCupHandleCallouts(
  pattern: ChartPattern,
  p: Projector,
  showCallouts = true,
): Array<{
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  detail: string;
}> {
  return layoutCallouts(pattern, p, showCallouts).map((box) => ({
    id: box.lines[0] ?? "callout",
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    title: box.lines[0] ?? "",
    detail: box.lines.slice(1).join("  "),
  }));
}

function paintStraightFormation(
  ctx: CanvasRenderingContext2D,
  layout: PatternHitLayout,
  p: Projector,
  opts: {
    lastTime?: ChartTime;
    lastClose?: number;
    interval?: ChartInterval;
    badges?: boolean;
    variant?: PatternPaintVariant;
    showCallouts?: boolean;
  },
) {
  const pattern = layout.pattern;
  const contour = layout.contour;
  const historical = patternIsHistorical(pattern);
  const phone = opts.variant === "phone";
  ctx.save();
  ctx.globalAlpha = historical ? 0.62 : 1;

  fillPatternInterior(ctx, interiorPolygon(layout));

  ctx.save();
  ctx.strokeStyle = CONTOUR;
  ctx.lineWidth = 2.25;
  ctx.setLineDash([]);
  ctx.lineJoin = "miter";
  ctx.lineCap = "butt";
  if (layout.boundaries.length > 0) {
    for (const line of layout.boundaries) strokeStraightContour(ctx, line);
  } else if (contour.length >= 2) {
    strokeStraightContour(ctx, contour);
  }
  if (layout.contractionArc.length >= 2) strokeStraightContour(ctx, layout.contractionArc);
  ctx.restore();

  if (pattern.status === "forming" || pattern.status === "developing") {
    highlightFormingFinalSegment(ctx, formingHighlightPoints(layout));
  }

  if (layout.neckline) {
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
  const startX = p.x(pattern.startTime) ?? contour[0]?.x ?? 8;
  const endX = p.x(pattern.endTime) ?? contour[contour.length - 1]?.x ?? plotRight;
  const left = Math.max(8, Math.min(startX, endX));
  const right = Math.min(plotRight, Math.max(left + 48, Math.max(startX, endX)));
  const targetLabel = pattern.targetReached
    ? patternTargetText(pattern)
    : `Target $${pattern.target.toFixed(2)} (${pattern.targetPct >= 0 ? "+" : ""}${pattern.targetPct.toFixed(1)}%)`;
  drawDashedLevel(ctx, p, pattern.target, left, right, TARGET, targetLabel);
  drawDashedLevel(ctx, p, pattern.invalidation, left, right, INVALIDATION, `Inv $${pattern.invalidation.toFixed(2)}`);
  if (!historical) drawFutureProjections(ctx, pattern, p, opts.lastTime, opts.lastClose, opts.interval);

  const nameY = Math.max(18, (layout.neckline?.y1 ?? contour[0]?.y ?? 24) - 8);
  drawInlineName(ctx, pattern, left, nameY);
  const lows = [
    ...contour.map((point) => point.y),
    ...layout.boundaries.flatMap((line) => line.map((point) => point.y)),
  ].filter((value) => Number.isFinite(value));
  const floor = lows.length ? Math.max(...lows) : p.height - 28;
  durationBracket(ctx, left, right, Math.min(p.height - 18, floor + 16), formationDurationLabel(pattern), phone);

  if (!phone && opts.showCallouts !== false) {
    for (const box of layoutPatternCallouts(pattern, p, true)) calloutBox(ctx, box);
  }
  ctx.restore();
  if (!phone && opts.badges !== false && layout.badge) drawBadge(ctx, layout.badge);
}

/** Canvas overlay. Uses price/time coordinates only, so Lightweight Charts autoscale stays on the candles. */
export function paintPatterns(
  ctx: CanvasRenderingContext2D,
  patterns: readonly ChartPattern[],
  p: Projector,
  opts: {
    lastTime?: ChartTime;
    lastClose?: number;
    interval?: ChartInterval;
    badges?: boolean;
    variant?: PatternPaintVariant;
    showCallouts?: boolean;
  } = {},
) {
  if (!patterns.length) return;
  const layouts = layoutPatternHits(patterns, p);
  for (const layout of layouts) {
    if (layout.pattern.kind === "cup-handle") paintCupHandle(ctx, layout, p, opts);
    else paintStraightFormation(ctx, layout, p, opts);
  }
}
