"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { chartHelpEntry, type ChartHelpId } from "@/lib/charts/chartHelp";

const POPUP_WIDTH = 340;
const GAP = 8;
const EDGE = 8;

export type ChartHelpAnchor = {
  id: ChartHelpId;
  rect: DOMRect;
};

export function placeChartHelpPopup(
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

export function useChartHelp() {
  const [anchor, setAnchor] = useState<ChartHelpAnchor | null>(null);
  const pinnedRef = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const closeNow = useCallback(() => {
    clearCloseTimer();
    pinnedRef.current = false;
    setAnchor(null);
  }, [clearCloseTimer]);

  const openFrom = useCallback((id: ChartHelpId, target: HTMLElement) => {
    clearCloseTimer();
    pinnedRef.current = true;
    setAnchor({ id, rect: target.getBoundingClientRect() });
  }, [clearCloseTimer]);

  const toggleFrom = useCallback((id: ChartHelpId, target: HTMLElement) => {
    clearCloseTimer();
    setAnchor((current) => {
      if (current?.id === id && pinnedRef.current) {
        pinnedRef.current = false;
        return null;
      }
      pinnedRef.current = true;
      return { id, rect: target.getBoundingClientRect() };
    });
  }, [clearCloseTimer]);

  const hoverFrom = useCallback((id: ChartHelpId, target: HTMLElement) => {
    clearCloseTimer();
    if (pinnedRef.current) return;
    setAnchor({ id, rect: target.getBoundingClientRect() });
  }, [clearCloseTimer]);

  const keepHover = useCallback(() => {
    clearCloseTimer();
  }, [clearCloseTimer]);

  const leaveHover = useCallback(() => {
    if (pinnedRef.current) return;
    clearCloseTimer();
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      if (!pinnedRef.current) setAnchor(null);
    }, 160);
  }, [clearCloseTimer]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  useEffect(() => {
    if (!anchor) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeNow();
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const popup = document.querySelector("[data-chart-help-popup]");
      if (popup?.contains(target)) return;
      if (target instanceof Element && (target.closest("[data-chart-help]") || target.closest("[data-chart-help-hover]"))) return;
      closeNow();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [anchor, closeNow]);

  return { anchor, openFrom, toggleFrom, hoverFrom, keepHover, leaveHover, closeNow };
}

export function ChartHelpButton({
  id,
  label,
  onToggle,
}: {
  id: ChartHelpId;
  label: string;
  onToggle: (id: ChartHelpId, target: HTMLElement) => void;
}) {
  return (
    <button
      type="button"
      data-chart-help={id}
      aria-label={`About ${label}`}
      title={`About ${label}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle(id, event.currentTarget);
      }}
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-zinc-400 bg-zinc-900 text-[10px] font-semibold text-zinc-100 hover:bg-zinc-800"
    >
      ?
    </button>
  );
}

export function ChartHelpPopup({
  anchor,
  onClose,
  onHoverKeep,
  onHoverLeave,
}: {
  anchor: ChartHelpAnchor | null;
  onClose: () => void;
  onHoverKeep?: () => void;
  onHoverLeave?: () => void;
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
      placeChartHelpPopup(
        anchor.rect,
        { width: box.width || POPUP_WIDTH, height: box.height || 280 },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [anchor]);

  if (!anchor || typeof document === "undefined") return null;
  const help = chartHelpEntry(anchor.id);
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-label={help.title}
      data-chart-help-popup={help.id}
      onMouseEnter={onHoverKeep}
      onMouseLeave={onHoverLeave}
      className="pointer-events-auto fixed z-[80] w-[340px] rounded-md border border-zinc-500 bg-zinc-950/95 p-3 text-xs text-zinc-100 shadow-lg"
      style={{
        left: pos?.left ?? Math.max(EDGE, anchor.rect.right + GAP),
        top: pos?.top ?? Math.max(EDGE, anchor.rect.top),
        colorScheme: "dark",
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-semibold text-zinc-50">{help.title}</div>
        <button
          type="button"
          aria-label="Close help"
          onClick={onClose}
          className="h-6 w-6 shrink-0 rounded border border-zinc-400 bg-zinc-900 text-sm text-zinc-100"
        >
          ×
        </button>
      </div>
      {help.subtitle ? <div className="mt-1 text-[11px] leading-4 text-zinc-200">{help.subtitle}</div> : null}
      <div className="mt-1 text-[10px] uppercase tracking-wide text-zinc-300">{help.params}</div>
      <div className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-300">What it is</div>
      <p className="mt-1 leading-4 text-zinc-200">{help.what}</p>
      <div className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-300">How to read it</div>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-zinc-200">
        {help.how.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="mt-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-300">Best way to use it</div>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-zinc-200">
        {help.practice.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {help.legend.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {help.legend.map((swatch) => (
            <li key={swatch.label} className="flex items-start gap-2 text-zinc-200">
              <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-sm border border-zinc-500" style={{ background: swatch.color }} />
              <span>{swatch.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {help.note ? <p className="mt-2 leading-4 text-zinc-300">{help.note}</p> : null}
    </div>,
    document.body,
  );
}
