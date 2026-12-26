/** Press-and-hold that opens the phone pattern info sheet. Cancels if the finger pans. */
export const PATTERN_HOLD_MS = 400;
export const PATTERN_HOLD_MOVE_PX = 10;
/** Ignore the release click that can land on the sheet backdrop after a hold opens it. */
export const PATTERN_SHEET_DISMISS_GUARD_MS = 450;

export function patternHoldMoved(dx: number, dy: number, threshold = PATTERN_HOLD_MOVE_PX): boolean {
  return Math.hypot(dx, dy) > threshold;
}

export function isTimeAxisPoint(y: number, chartHeight: number, timeAxisHeight: number): boolean {
  if (!(chartHeight > 0)) return false;
  return y >= chartHeight - Math.max(0, timeAxisHeight);
}

export type PatternHoldIgnore = {
  plotWidth: number;
  plotHeight: number;
  scaleWidth: number;
  timeAxisHeight: number;
  edgePx?: number;
};

/** Skip axis scrub strips and the left-edge back swipe so those gestures stay in charge. */
export function patternHoldIgnoresPoint(
  x: number,
  y: number,
  box: PatternHoldIgnore,
  isPriceAxis: (x: number, y: number, width: number, height: number, scaleWidth: number, timeAxisHeight: number) => boolean,
): boolean {
  const edge = box.edgePx ?? 24;
  if (x <= edge) return true;
  if (isPriceAxis(x, y, box.plotWidth, box.plotHeight, box.scaleWidth, box.timeAxisHeight)) return true;
  if (isTimeAxisPoint(y, box.plotHeight, box.timeAxisHeight)) return true;
  return false;
}

/** Backdrop taps close the sheet only when that same gesture started on the backdrop. */
export function patternSheetBackdropCloses(input: {
  downOnBackdrop: boolean;
  openedAt: number;
  now: number;
  guardMs?: number;
}): boolean {
  if (!input.downOnBackdrop) return false;
  const guard = input.guardMs ?? PATTERN_SHEET_DISMISS_GUARD_MS;
  return input.now - input.openedAt >= guard;
}

export type PatternHoldBinding = {
  destroy(): void;
};

/**
 * Still press for PATTERN_HOLD_MS opens the sheet. Movement, a second finger,
 * or lifting early cancels. Listeners stay passive so chart pan and pinch keep working.
 * Pointer-up is tracked on the window because the sheet can open under the finger
 * and receive the release outside the chart host.
 */
export function bindPatternHold(
  host: HTMLElement,
  opts: {
    enabled: () => boolean;
    ignorePoint: (x: number, y: number) => boolean;
    onHold: () => void;
    holdMs?: number;
    movePx?: number;
  },
): PatternHoldBinding {
  const holdMs = opts.holdMs ?? PATTERN_HOLD_MS;
  const movePx = opts.movePx ?? PATTERN_HOLD_MOVE_PX;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { id: number; x: number; y: number } | null = null;
  let pointers = 0;

  function clearTimer() {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function cancel() {
    clearTimer();
    start = null;
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointers += 1;
    if (pointers > 1) {
      cancel();
      return;
    }
    if (!opts.enabled()) return;
    if (event.target instanceof Element && event.target.closest(".pattern-readout, .pattern-info-back, .pattern-info-sheet")) {
      return;
    }
    const rect = host.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (opts.ignorePoint(x, y)) return;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      if (!start || start.id !== event.pointerId) return;
      start = null;
      opts.onHold();
    }, holdMs);
  }

  function onPointerMove(event: PointerEvent) {
    if (!start || event.pointerId !== start.id) return;
    if (patternHoldMoved(event.clientX - start.x, event.clientY - start.y, movePx)) cancel();
  }

  function onPointerUp(event: PointerEvent) {
    pointers = Math.max(0, pointers - 1);
    if (start && event.pointerId === start.id) cancel();
    if (pointers === 0) cancel();
  }

  function onContextMenu(event: Event) {
    event.preventDefault();
  }

  host.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  host.addEventListener("contextmenu", onContextMenu);

  return {
    destroy() {
      cancel();
      host.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      host.removeEventListener("contextmenu", onContextMenu);
    },
  };
}
