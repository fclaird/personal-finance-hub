/**
 * Touch scaling for the phone chart's right-hand price axis.
 *
 * lightweight-charts scales that axis on a mouse drag, and resets it on a
 * double-click. On a finger it does not. The axis treats a vertical touch as a
 * page scroll whenever `handleScroll.vertTouchDrag` is false (it is false so a
 * vertical drag on the candles does not slide the price window). The axis also
 * has no pinch handler: plot pinch only zooms time.
 *
 * Touches that start on the price axis are handled here. Plot touches are left
 * for the chart (horizontal pan, horizontal pinch, crosshair).
 *
 * Log mode keeps its internal range in log units. `getVisibleRange` returns
 * prices; `setVisibleRange` in v5.3 writes those numbers straight into the
 * internal range. Callers pass `effect.internal` to `setVisibleRange`.
 */

export const PRICE_AXIS_MIN_PX = 64;
export const PRICE_AXIS_SLOP_PX = 12;

const TAP_MOVE_PX = 10;
const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_DISTANCE_PX = 30;
const TAP_MAX_MS = 450;
const PINCH_ARM_PX = 8;
const COEFF_MIN = 0.1;
const COEFF_MAX = 40;

export type ScaleMode = "linear" | "log";

export type PriceRange = { from: number; to: number };

export type LogFormula = { logicalOffset: number; coordOffset: number };

export const DEFAULT_LOG_FORMULA: LogFormula = { logicalOffset: 4, coordOffset: 0.0001 };

export type ScaleReading = {
  plotWidth: number;
  plotHeight: number;
  scaleWidth: number;
  timeAxisHeight: number;
  range: PriceRange;
  mode: ScaleMode;
};

export type AxisSample = { id: number; x: number; y: number; onAxis: boolean };

export type AxisEffect =
  | { type: "none"; capture: boolean }
  | { type: "scale"; capture: true; range: PriceRange; internal: PriceRange }
  | { type: "reset"; capture: true };

const NONE_PASS: AxisEffect = { type: "none", capture: false };
const NONE_HOLD: AxisEffect = { type: "none", capture: true };

/** Same log mapping lightweight-charts uses for a price scale (`price-scale-conversions`). */
export function logFormulaForPriceRange(from: number, to: number): LogFormula {
  const diff = Math.abs(to - from);
  if (!(diff >= 1e-15) || diff >= 1) return DEFAULT_LOG_FORMULA;
  const digits = Math.ceil(Math.abs(Math.log10(diff)));
  const logicalOffset = DEFAULT_LOG_FORMULA.logicalOffset + digits;
  return { logicalOffset, coordOffset: 1 / 10 ** logicalOffset };
}

export function toLog(price: number, formula: LogFormula): number {
  const magnitude = Math.abs(price);
  if (magnitude < 1e-15) return 0;
  const value = Math.log10(magnitude + formula.coordOffset) + formula.logicalOffset;
  return price < 0 ? -value : value;
}

export function fromLog(logical: number, formula: LogFormula): number {
  const magnitude = Math.abs(logical);
  if (magnitude < 1e-15) return 0;
  const value = 10 ** (magnitude - formula.logicalOffset) - formula.coordOffset;
  return logical < 0 ? -value : value;
}

/** Grab strip on the right. At least a thumb, a little wider than the labels, capped so the candles stay usable. */
export function priceAxisHitWidth(scaleWidth: number, chartWidth: number): number {
  const wanted = Math.max(PRICE_AXIS_MIN_PX, Math.max(0, scaleWidth)) + PRICE_AXIS_SLOP_PX;
  const cap = Math.max(PRICE_AXIS_MIN_PX, Math.min(Math.max(0, chartWidth) * 0.28, 112));
  return Math.min(cap, wanted);
}

export function isPriceAxisPoint(
  x: number,
  y: number,
  chartWidth: number,
  chartHeight: number,
  scaleWidth: number,
  timeAxisHeight: number,
): boolean {
  if (!(chartWidth > 0) || !(chartHeight > 0)) return false;
  const hit = priceAxisHitWidth(scaleWidth, chartWidth);
  const axisBottom = chartHeight - Math.max(0, timeAxisHeight);
  return x >= chartWidth - hit && x <= chartWidth + 1 && y >= 0 && y < axisBottom;
}

/** True when the symbol or timeframe changed and the price scale should return to autoscale. */
export function autoscaleOnSeriesChange(previousKey: string | null, nextKey: string): boolean {
  return previousKey !== nextKey;
}

export function clampScaleCoeff(coeff: number): number {
  if (!Number.isFinite(coeff) || coeff <= 0) return 1;
  return Math.min(COEFF_MAX, Math.max(COEFF_MIN, coeff));
}

/**
 * Coefficient from a vertical drag. Matches lightweight-charts `PriceScale.scaleTo`:
 * finger up zooms in, finger down zooms out, anchored on the gesture start.
 */
export function dragScaleCoeff(plotHeight: number, startY: number, y: number): number {
  const height = Math.max(1, plotHeight);
  const pad = (height - 1) * 0.2;
  const startInv = Math.max(0, height - startY);
  const inv = Math.max(0, height - y);
  return clampScaleCoeff((startInv + pad) / (inv + pad));
}

/** Spread the fingers to zoom in. Uses the vertical span so a sideways twist does not zoom price. */
export function pinchScaleCoeff(startSpan: number, span: number): number {
  if (!(startSpan >= PINCH_ARM_PX)) return 1;
  const safeSpan = Math.max(span, PINCH_ARM_PX);
  return clampScaleCoeff(startSpan / safeSpan);
}

export function scalePriceRange(range: PriceRange, coeff: number, mode: ScaleMode, formula: LogFormula = DEFAULT_LOG_FORMULA): PriceRange | null {
  if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || !(range.to > range.from)) return null;
  const c = clampScaleCoeff(coeff);
  if (mode === "log") {
    if (!(range.from > 0) || !(range.to > 0)) return null;
    const logFrom = toLog(range.from, formula);
    const logTo = toLog(range.to, formula);
    if (!(logTo > logFrom)) return null;
    const center = (logFrom + logTo) / 2;
    const half = ((logTo - logFrom) / 2) * c;
    const from = fromLog(center - half, formula);
    const to = fromLog(center + half, formula);
    if (!(to > from) || !Number.isFinite(from) || !Number.isFinite(to) || !(from > 0)) return null;
    return { from, to };
  }
  const center = (range.from + range.to) / 2;
  const half = ((range.to - range.from) / 2) * c;
  const from = center - half;
  const to = center + half;
  if (!(to > from) || !Number.isFinite(from) || !Number.isFinite(to)) return null;
  return { from, to };
}

function none(capture: boolean): AxisEffect {
  return capture ? NONE_HOLD : NONE_PASS;
}

function byId(samples: readonly AxisSample[]): AxisSample[] {
  return samples.slice().sort((a, b) => a.id - b.id);
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function usable(reading: ScaleReading | null): reading is ScaleReading {
  return Boolean(reading && reading.plotHeight > 0 && reading.range.to > reading.range.from && Number.isFinite(reading.range.from));
}

/**
 * One price-axis gesture. Scales from the range at gesture start (or when a
 * second finger joins) so each move does not compound rounding.
 * The log formula is pinned when autoscale ends, from that visible price window,
 * and kept until double-tap or a symbol/timeframe change.
 */
export class PriceAxisSession {
  private phase: "idle" | "active" = "idle";
  private origin: PriceRange | null = null;
  private mode: ScaleMode = "linear";
  private formula: LogFormula = DEFAULT_LOG_FORMULA;
  private formulaPinned = false;
  private plotHeight = 1;
  private anchorId = 0;
  private anchorX = 0;
  private anchorY = 0;
  private downAt = 0;
  private dragged = false;
  private multi = false;
  private pinch: { id0: number; id1: number; y0: number; y1: number } | null = null;
  private lastTap: { x: number; y: number; t: number } | null = null;

  isActive(): boolean {
    return this.phase === "active";
  }

  /** Drop a manual log formula so the next gesture reads the autoscale window. */
  resetSeries(): void {
    this.phase = "idle";
    this.origin = null;
    this.pinch = null;
    this.dragged = false;
    this.multi = false;
    this.formulaPinned = false;
    this.formula = DEFAULT_LOG_FORMULA;
    this.lastTap = null;
  }

  pointerDown(changed: AxisSample, all: readonly AxisSample[], now: number, reading: ScaleReading | null): AxisEffect {
    if (this.phase === "idle") {
      const fingers = byId(all);
      if (fingers.length === 0 || fingers.some((sample) => !sample.onAxis) || !changed.onAxis || !usable(reading)) return NONE_PASS;
      const anchor = fingers[0] ?? changed;
      this.phase = "active";
      this.origin = { from: reading.range.from, to: reading.range.to };
      this.mode = reading.mode;
      this.plotHeight = reading.plotHeight;
      this.anchorId = anchor.id;
      this.anchorX = anchor.x;
      this.anchorY = anchor.y;
      this.downAt = now;
      this.dragged = false;
      this.multi = fingers.length > 1;
      this.pinch = null;
      this.armPinch(fingers, reading);
      return NONE_HOLD;
    }
    this.multi = true;
    this.armPinch(all, reading);
    return NONE_HOLD;
  }

  pointerMove(all: readonly AxisSample[], reading: ScaleReading | null): AxisEffect {
    if (this.phase !== "active" || !this.origin) return NONE_PASS;
    if (usable(reading) && reading.plotHeight > 0) this.plotHeight = reading.plotHeight;
    if (this.pinch) {
      const a = all.find((sample) => sample.id === this.pinch?.id0);
      const b = all.find((sample) => sample.id === this.pinch?.id1);
      if (!a || !b) {
        this.pinch = null;
      } else {
        const startSpan = Math.abs(this.pinch.y0 - this.pinch.y1);
        const span = Math.abs(a.y - b.y);
        if (Math.abs(span - startSpan) < PINCH_ARM_PX) return NONE_HOLD;
        return this.emit(pinchScaleCoeff(startSpan, span));
      }
    }
    this.armPinch(all, reading);
    if (this.pinch) return NONE_HOLD;
    const finger = all.find((sample) => sample.id === this.anchorId) ?? byId(all)[0];
    if (!finger) return NONE_HOLD;
    if (distance(finger, { x: this.anchorX, y: this.anchorY }) < TAP_MOVE_PX) return NONE_HOLD;
    const coeff = dragScaleCoeff(this.plotHeight, this.anchorY, finger.y);
    if (Math.abs(coeff - 1) < 1e-4) {
      this.dragged = true;
      return NONE_HOLD;
    }
    return this.emit(coeff);
  }

  pointerUp(changed: AxisSample, remaining: readonly AxisSample[], now: number, reading: ScaleReading | null): AxisEffect {
    if (this.phase !== "active") return NONE_PASS;
    if (remaining.length > 0) {
      const next = remaining.find((sample) => sample.id === this.anchorId) ?? byId(remaining)[0];
      if (next) {
        this.anchorId = next.id;
        this.anchorX = next.x;
        this.anchorY = next.y;
      }
      if (remaining.length < 2) this.pinch = null;
      if (usable(reading)) this.origin = { from: reading.range.from, to: reading.range.to };
      this.dragged = true;
      this.multi = true;
      return NONE_HOLD;
    }
    const tap =
      !this.dragged &&
      !this.multi &&
      now - this.downAt <= TAP_MAX_MS &&
      distance(changed, { x: this.anchorX, y: this.anchorY }) < TAP_MOVE_PX;
    this.phase = "idle";
    this.origin = null;
    this.pinch = null;
    this.dragged = false;
    this.multi = false;
    if (!tap) return NONE_HOLD;
    const previous = this.lastTap;
    if (previous && now - previous.t <= DOUBLE_TAP_MS && distance(previous, changed) <= DOUBLE_TAP_DISTANCE_PX) {
      this.lastTap = null;
      this.formulaPinned = false;
      this.formula = DEFAULT_LOG_FORMULA;
      return { type: "reset", capture: true };
    }
    this.lastTap = { x: changed.x, y: changed.y, t: now };
    return NONE_HOLD;
  }

  cancel(): void {
    this.phase = "idle";
    this.origin = null;
    this.pinch = null;
    this.dragged = false;
    this.multi = false;
  }

  private armPinch(all: readonly AxisSample[], reading: ScaleReading | null): void {
    if (this.pinch) return;
    const axis = byId(all.filter((sample) => sample.onAxis));
    if (axis.length < 2) return;
    const a = axis[0];
    const b = axis[1];
    if (!a || !b) return;
    this.pinch = { id0: a.id, id1: b.id, y0: a.y, y1: b.y };
    this.multi = true;
    if (usable(reading)) {
      this.origin = { from: reading.range.from, to: reading.range.to };
      this.plotHeight = reading.plotHeight;
      this.mode = this.formulaPinned ? this.mode : reading.mode;
    }
  }

  private emit(coeff: number): AxisEffect {
    if (!this.origin) return NONE_HOLD;
    this.pinFormula(this.origin);
    const next = scalePriceRange(this.origin, coeff, this.mode, this.formula);
    if (!next) return NONE_HOLD;
    this.dragged = true;
    const internal =
      this.mode === "log"
        ? { from: toLog(next.from, this.formula), to: toLog(next.to, this.formula) }
        : { from: next.from, to: next.to };
    if (!(internal.to > internal.from) || !Number.isFinite(internal.from) || !Number.isFinite(internal.to)) return NONE_HOLD;
    return { type: "scale", capture: true, range: next, internal };
  }

  private pinFormula(origin: PriceRange): void {
    if (this.formulaPinned) return;
    this.formula = this.mode === "log" ? logFormulaForPriceRange(origin.from, origin.to) : DEFAULT_LOG_FORMULA;
    this.formulaPinned = true;
  }
}

export type PriceAxisBridge = {
  read(): ScaleReading | null;
  apply(internal: PriceRange): void;
  reset(): void;
};

function sampleList(touches: TouchList, rect: DOMRect, reading: ScaleReading | null): AxisSample[] {
  const out: AxisSample[] = [];
  for (let index = 0; index < touches.length; index++) {
    const touch = touches.item(index);
    if (!touch) continue;
    const x = touch.clientX - rect.left;
    const y = touch.clientY - rect.top;
    out.push({
      id: touch.identifier,
      x,
      y,
      onAxis: reading
        ? isPriceAxisPoint(x, y, reading.plotWidth, reading.plotHeight, reading.scaleWidth, reading.timeAxisHeight)
        : false,
    });
  }
  return out;
}

function hold(effect: AxisEffect, event: Event): void {
  if (!effect.capture) return;
  event.stopPropagation();
  if (event.cancelable) event.preventDefault();
}

/**
 * Capture-phase touch listeners. Axis gestures never reach the chart canvas,
 * so they cannot also pan time. `touch-action: none` on the canvas plus
 * preventDefault keeps iOS Safari from page-zooming or rubber-banding.
 */
export function bindPriceAxisTouch(host: HTMLElement, bridge: PriceAxisBridge): { destroy(): void; resetSeries(): void } {
  const session = new PriceAxisSession();

  function readingNow(): ScaleReading | null {
    try {
      return bridge.read();
    } catch {
      return null;
    }
  }

  function onStart(event: TouchEvent) {
    const reading = readingNow();
    const rect = host.getBoundingClientRect();
    const all = sampleList(event.touches, rect, reading);
    const changedTouch = event.changedTouches.item(0);
    const changed = all.find((sample) => sample.id === changedTouch?.identifier) ?? all[all.length - 1];
    if (!changed) return;
    const effect = session.pointerDown(changed, all, event.timeStamp || performance.now(), reading);
    hold(effect, event);
  }

  function onMove(event: TouchEvent) {
    const reading = readingNow();
    const all = sampleList(event.touches, host.getBoundingClientRect(), reading);
    const effect = session.pointerMove(all, reading);
    if (effect.type === "scale") bridge.apply(effect.internal);
    hold(effect, event);
  }

  function onEnd(event: TouchEvent) {
    const reading = readingNow();
    const rect = host.getBoundingClientRect();
    const remaining = sampleList(event.touches, rect, reading);
    const changedTouch = event.changedTouches.item(0);
    const changed: AxisSample = changedTouch
      ? {
          id: changedTouch.identifier,
          x: changedTouch.clientX - rect.left,
          y: changedTouch.clientY - rect.top,
          onAxis: false,
        }
      : { id: -1, x: 0, y: 0, onAxis: false };
    const effect = session.pointerUp(changed, remaining, event.timeStamp || performance.now(), reading);
    if (effect.type === "reset") bridge.reset();
    hold(effect, event);
  }

  function onCancel() {
    session.cancel();
  }

  function onDoubleClick(event: MouseEvent) {
    const reading = readingNow();
    if (!reading) return;
    const rect = host.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (!isPriceAxisPoint(x, y, reading.plotWidth, reading.plotHeight, reading.scaleWidth, reading.timeAxisHeight)) return;
    session.resetSeries();
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
    bridge.reset();
  }

  const listen: AddEventListenerOptions = { capture: true, passive: false };
  host.addEventListener("touchstart", onStart, listen);
  host.addEventListener("touchmove", onMove, listen);
  host.addEventListener("touchend", onEnd, listen);
  host.addEventListener("touchcancel", onCancel, listen);
  host.addEventListener("dblclick", onDoubleClick, true);

  return {
    destroy() {
      host.removeEventListener("touchstart", onStart, listen);
      host.removeEventListener("touchmove", onMove, listen);
      host.removeEventListener("touchend", onEnd, listen);
      host.removeEventListener("touchcancel", onCancel, listen);
      host.removeEventListener("dblclick", onDoubleClick, true);
    },
    resetSeries() {
      session.resetSeries();
    },
  };
}
