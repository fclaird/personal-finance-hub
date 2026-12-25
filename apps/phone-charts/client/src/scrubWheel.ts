export const SCRUB_HOLD_MS = 160;
export const SCRUB_DRAG_PX = 8;
export const SCRUB_STEP_PX = 28;

export function scrubMoved(deltaY: number, threshold = SCRUB_DRAG_PX): boolean {
  return Math.abs(deltaY) > threshold;
}

/** Map a vertical drag onto an option index. Positive deltaY moves down the list. */
export function scrubIndex(input: {
  startIndex: number;
  deltaY: number;
  count: number;
  stepPx?: number;
  wrap?: boolean;
}): number {
  const count = Math.max(0, Math.floor(input.count));
  if (count <= 0) return 0;
  const step = input.stepPx && input.stepPx > 0 ? input.stepPx : SCRUB_STEP_PX;
  const start = Math.min(count - 1, Math.max(0, Math.floor(input.startIndex)));
  const steps = Math.round(input.deltaY / step);
  const raw = start + steps;
  if (input.wrap) return ((raw % count) + count) % count;
  return Math.min(count - 1, Math.max(0, raw));
}
