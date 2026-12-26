export type ChartShortcutTarget = {
  tagName?: string;
  isContentEditable?: boolean;
  inMaSettings?: boolean;
};

export type ChartShortcutEvent = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  target: ChartShortcutTarget | null;
  textSelection: string;
  selectedDrawingId: string | null;
  clipboardReady: boolean;
  drawingsLocked: boolean;
};

export type ChartShortcutAction =
  | { kind: "cycle-mode"; direction: -1 | 1 }
  | { kind: "cycle-overlay"; direction: -1 | 1 }
  | { kind: "copy-drawing" }
  | { kind: "paste-drawing" };

export function isEditableChartTarget(target: ChartShortcutTarget | null): boolean {
  if (!target) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(target.isContentEditable);
}

function copyPasteModifier(event: ChartShortcutEvent): boolean {
  return (event.metaKey || event.ctrlKey) && !event.altKey;
}

/**
 * Desktop chart shortcuts that should steal the key. Null means the existing
 * workspace handler (or the browser) should keep going.
 */
export function chartShortcutAction(event: ChartShortcutEvent): ChartShortcutAction | null {
  if (isEditableChartTarget(event.target)) return null;

  if (copyPasteModifier(event) && (event.key === "c" || event.key === "C")) {
    if (event.textSelection) return null;
    if (!event.selectedDrawingId) return null;
    return { kind: "copy-drawing" };
  }

  if (copyPasteModifier(event) && (event.key === "v" || event.key === "V")) {
    if (event.textSelection) return null;
    if (!event.clipboardReady || event.drawingsLocked) return null;
    return { kind: "paste-drawing" };
  }

  if (event.metaKey || event.ctrlKey || event.altKey) return null;

  if (event.key === "ArrowRight") return { kind: "cycle-mode", direction: 1 };
  if (event.key === "ArrowLeft") return { kind: "cycle-mode", direction: -1 };

  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    if (event.target?.inMaSettings) return null;
    return { kind: "cycle-overlay", direction: event.key === "ArrowDown" ? 1 : -1 };
  }

  return null;
}
