"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { homilyHelpEntry, type HomilyHelpId } from "@/lib/charts/homily/homilyHelp";

const CLOSE_GRACE_MS = 120;
const POPUP_WIDTH = 320;
const GAP = 8;
const EDGE = 8;

export type HomilyHelpAnchor = {
  id: HomilyHelpId;
  rect: DOMRect;
};

export function placeHomilyHelpPopup(
  anchor: DOMRect,
  popup: { width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; top: number } {
  let left = anchor.right + GAP;
  if (left + popup.width > viewport.width - EDGE) left = anchor.left - popup.width - GAP;
  if (left < EDGE) left = EDGE;
  if (left + popup.width > viewport.width - EDGE) left = Math.max(EDGE, viewport.width - popup.width - EDGE);
  let top = anchor.top;
  if (top + popup.height > viewport.height - EDGE) top = viewport.height - popup.height - EDGE;
  if (top < EDGE) top = EDGE;
  return { left, top };
}

export function useHomilyHelp() {
  const [anchor, setAnchor] = useState<HomilyHelpAnchor | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const closeNow = useCallback(() => {
    cancelClose();
    setAnchor(null);
  }, [cancelClose]);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setAnchor(null);
    }, CLOSE_GRACE_MS);
  }, [cancelClose]);

  const openFrom = useCallback(
    (id: HomilyHelpId, target: HTMLElement) => {
      cancelClose();
      setAnchor({ id, rect: target.getBoundingClientRect() });
    },
    [cancelClose],
  );

  useEffect(() => {
    if (!anchor) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeNow();
    };
    const onScroll = () => closeNow();
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [anchor, closeNow]);

  useEffect(() => () => cancelClose(), [cancelClose]);

  return { anchor, openFrom, scheduleClose, cancelClose, closeNow };
}

export function HomilyHelpTarget({
  id,
  onOpen,
  onLeave,
  children,
}: {
  id: HomilyHelpId;
  onOpen: (id: HomilyHelpId, target: HTMLElement) => void;
  onLeave: () => void;
  children: ReactNode;
}) {
  return (
    <div
      tabIndex={0}
      data-homily-help={id}
      className="col-span-2"
      onMouseOver={(event) => {
        event.stopPropagation();
        onOpen(id, event.currentTarget);
      }}
      onMouseOut={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        onLeave();
      }}
      onFocus={(event) => onOpen(id, event.currentTarget)}
      onBlur={onLeave}
    >
      {children}
    </div>
  );
}

export function HomilyHelpPopup({
  anchor,
  onEnter,
  onLeave,
}: {
  anchor: HomilyHelpAnchor | null;
  onEnter: () => void;
  onLeave: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!anchor || !ref.current) {
      setPos(null);
      return;
    }
    const box = ref.current.getBoundingClientRect();
    setPos(
      placeHomilyHelpPopup(anchor.rect, { width: box.width || POPUP_WIDTH, height: box.height || 240 }, {
        width: window.innerWidth,
        height: window.innerHeight,
      }),
    );
  }, [anchor]);

  if (!anchor || typeof document === "undefined") return null;
  const help = homilyHelpEntry(anchor.id);
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      data-homily-help-popup={help.id}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="pointer-events-auto fixed z-[80] w-[320px] rounded-md border border-zinc-500 bg-zinc-950/95 p-3 text-xs text-zinc-100 shadow-lg"
      style={{
        left: pos?.left ?? Math.max(EDGE, anchor.rect.right + GAP),
        top: pos?.top ?? Math.max(EDGE, anchor.rect.top),
        colorScheme: "dark",
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-semibold text-zinc-50">{help.title}</div>
        <span className="shrink-0 rounded border border-zinc-500 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-200">
          {help.placement}
        </span>
      </div>
      {help.subtitle ? <div className="mt-1 text-[11px] leading-4 text-zinc-200">{help.subtitle}</div> : null}
      <div className="mt-1 text-[10px] uppercase tracking-wide text-zinc-300">{help.params}</div>
      <p className="mt-2 leading-4 text-zinc-200">{help.summary}</p>
      <div className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-300">What it shows</div>
      <ul className="mt-1 space-y-1">
        {help.legend.map((swatch) => (
          <li key={swatch.label} className="flex items-start gap-2 text-zinc-200">
            <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-sm border border-zinc-500" style={{ background: swatch.color }} />
            <span>{swatch.label}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-300">How to read it</div>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-zinc-200">
        {help.signals.map((signal) => (
          <li key={signal}>{signal}</li>
        ))}
      </ul>
      {help.note ? <p className="mt-2 leading-4 text-zinc-300">{help.note}</p> : null}
    </div>,
    document.body,
  );
}
