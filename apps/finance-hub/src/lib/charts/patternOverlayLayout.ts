export type OverlayViewport = { width: number; height: number };
export type OverlaySize = { width: number; height: number };
export type OverlayPoint = { left: number; top: number };
export type OverlayOffset = { dx: number; dy: number };

export const PATTERN_READOUT_WIDTH = 340;
export const PATTERN_READOUT_HEIGHT = 32;
export const PATTERN_CARD_WIDTH = 360;
export const PATTERN_CARD_HEIGHT = 380;

export function clampOverlayPoint(
  point: OverlayPoint,
  size: OverlaySize,
  viewport: OverlayViewport,
  edge = 8,
): OverlayPoint {
  const maxLeft = Math.max(edge, viewport.width - size.width - edge);
  const maxTop = Math.max(edge, viewport.height - size.height - edge);
  return {
    left: Math.min(maxLeft, Math.max(edge, point.left)),
    top: Math.min(maxTop, Math.max(edge, point.top)),
  };
}

/** Default readout sits beside the pattern badge, preferring the future-bar gutter so candles stay clear. */
export function placePatternReadout(
  badge: { x: number; y: number; width: number; height: number } | null,
  size: OverlaySize,
  viewport: OverlayViewport,
  plotRight?: number,
): OverlayPoint {
  const gutter = plotRight && plotRight > 0 ? plotRight : viewport.width;
  let left = badge ? badge.x : Math.max(8, gutter - size.width - 8);
  let top = badge ? badge.y + badge.height + 8 : 12;
  if (left + size.width > gutter - 4) left = Math.max(8, Math.min(left, gutter - size.width - 4));
  if (badge && top + size.height > viewport.height - 8) top = badge.y - size.height - 8;
  if (badge && left < badge.x + badge.width + 6 && left + size.width > badge.x) {
    const rightOfBadge = badge.x + badge.width + 8;
    if (rightOfBadge + size.width <= viewport.width - 8) left = rightOfBadge;
  }
  return clampOverlayPoint({ left, top }, size, viewport);
}

export function applyOverlayOffset(
  origin: OverlayPoint,
  offset: OverlayOffset,
  size: OverlaySize,
  viewport: OverlayViewport,
): OverlayPoint {
  return clampOverlayPoint({ left: origin.left + offset.dx, top: origin.top + offset.dy }, size, viewport);
}
