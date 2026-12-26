export type PatternHoverHold = {
  badgeHover: boolean;
  cardHover: boolean;
  readoutDrag: boolean;
  cardDrag: boolean;
};

export const PATTERN_HOVER_HIDE_MS = 180;

const OVERLAY_SELECTOR = "[data-pattern-hover-card], [data-pattern-readout], [data-pattern-badge], [data-pattern-card-drag]";

export function patternHoverHeld(hold: PatternHoverHold): boolean {
  return hold.badgeHover || hold.cardHover || hold.readoutDrag || hold.cardDrag;
}

/** Chart panning (`buttons !== 0`) must not dismiss the card while an overlay is hovered or dragged. */
export function patternPointerClearsHover(buttons: number, hold: PatternHoverHold): boolean {
  if (patternHoverHeld(hold)) return false;
  return buttons !== 0;
}

export function isPatternOverlayTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const node = target as { closest?: (selector: string) => unknown };
  if (typeof node.closest !== "function") return false;
  return Boolean(node.closest(OVERLAY_SELECTOR));
}

export function shouldKeepPatternHoverOnLeave(opts: {
  relatedTarget: EventTarget | null;
  hold: PatternHoverHold;
}): boolean {
  if (patternHoverHeld(opts.hold)) return true;
  return isPatternOverlayTarget(opts.relatedTarget);
}
