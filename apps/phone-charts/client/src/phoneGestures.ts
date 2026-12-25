export const EDGE_SWIPE_PX = 24;
export const EDGE_COMMIT_PX = 60;
export const DRAWER_DISMISS_PX = 80;
export const DRAWER_FLICK_PX_PER_MS = 0.55;
export const TICKER_SWIPE_PX = 36;

export function edgeSwipeStarts(clientX: number, edgePx = EDGE_SWIPE_PX): boolean {
  return clientX <= edgePx;
}

/** Rightward swipe from the left edge, clearly more horizontal than vertical. */
export function edgeSwipeCommits(dx: number, dy: number, commitPx = EDGE_COMMIT_PX): boolean {
  return dx >= commitPx && dx > Math.abs(dy) * 1.5;
}

export function drawerDragOffset(dy: number): number {
  return dy > 0 ? dy : 0;
}

export function drawerShouldDismiss(dy: number, velocityPxPerMs: number, threshold = DRAWER_DISMISS_PX): boolean {
  if (dy >= threshold) return true;
  return dy > 24 && velocityPxPerMs >= DRAWER_FLICK_PX_PER_MS;
}

export function tickerSwipeStep(dx: number, dy: number, threshold = TICKER_SWIPE_PX): -1 | 0 | 1 {
  if (Math.abs(dx) < threshold || Math.abs(dx) <= Math.abs(dy) * 1.4) return 0;
  return dx < 0 ? 1 : -1;
}

export function stepHybridSymbol(symbols: readonly string[], current: string | null, step: -1 | 1): string | null {
  if (symbols.length === 0) return null;
  const index = current ? symbols.indexOf(current) : -1;
  if (index < 0) return symbols[0] ?? null;
  return symbols[(index + step + symbols.length) % symbols.length] ?? null;
}

export function scrubGestureWins(dx: number, dy: number): boolean {
  return Math.abs(dy) > Math.abs(dx);
}
