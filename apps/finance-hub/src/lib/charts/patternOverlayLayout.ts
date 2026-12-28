export type OverlayViewport = { width: number; height: number };
export type OverlaySize = { width: number; height: number };
export type OverlayPoint = { left: number; top: number };
export type OverlayOffset = { dx: number; dy: number };

/** Matches the readout cap so clamp uses the painted width, including stepper / Mute / Bubbles. */
export const PATTERN_READOUT_WIDTH = 640;
export const PATTERN_READOUT_HEIGHT = 36;
export const PATTERN_READOUT_MAX_FRACTION = 0.92;
export const PATTERN_CARD_WIDTH = 360;
/** Tall enough for the explanation card after the volatility line (~556px live). */
export const PATTERN_CARD_HEIGHT = 560;
export const PATTERN_OVERLAY_EDGE = 8;

export function patternReadoutSize(viewport: OverlayViewport): OverlaySize {
  const maxWidth = Math.max(120, Math.floor(viewport.width * PATTERN_READOUT_MAX_FRACTION));
  return {
    width: Math.min(PATTERN_READOUT_WIDTH, maxWidth, Math.max(120, viewport.width - PATTERN_OVERLAY_EDGE * 2)),
    height: PATTERN_READOUT_HEIGHT,
  };
}

export function clampOverlayPoint(
  point: OverlayPoint,
  size: OverlaySize,
  viewport: OverlayViewport,
  edge = PATTERN_OVERLAY_EDGE,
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
  let left = badge ? badge.x : Math.max(PATTERN_OVERLAY_EDGE, gutter - size.width - PATTERN_OVERLAY_EDGE);
  let top = badge ? badge.y + badge.height + 8 : 12;
  if (left + size.width > gutter - 4) left = Math.max(PATTERN_OVERLAY_EDGE, Math.min(left, gutter - size.width - 4));
  if (badge && top + size.height > viewport.height - PATTERN_OVERLAY_EDGE) top = badge.y - size.height - 8;
  if (badge && left < badge.x + badge.width + 6 && left + size.width > badge.x) {
    const rightOfBadge = badge.x + badge.width + 8;
    if (rightOfBadge + size.width <= viewport.width - PATTERN_OVERLAY_EDGE) left = rightOfBadge;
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

export function overlayDragOffset(
  orig: OverlayOffset,
  start: { x: number; y: number },
  current: { x: number; y: number },
): OverlayOffset {
  return {
    dx: orig.dx + (current.x - start.x),
    dy: orig.dy + (current.y - start.y),
  };
}
