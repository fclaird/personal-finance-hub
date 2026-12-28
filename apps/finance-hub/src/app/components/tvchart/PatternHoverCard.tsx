"use client";

import { useEffect, useRef, useState } from "react";

import { patternHelpCard, placePatternTooltip } from "@/lib/charts/patternHelp";
import {
  PATTERN_CARD_HEIGHT,
  PATTERN_CARD_WIDTH,
  applyOverlayOffset,
  clampOverlayPoint,
  overlayDragOffset,
  type OverlayOffset,
} from "@/lib/charts/patternOverlayLayout";
import type { ChartPattern } from "@/lib/charts/patterns";

export function PatternHoverCard({
  pattern,
  anchor,
  viewport,
  offset,
  onOffsetChange,
  onHoverChange,
  onDragChange,
}: {
  pattern: ChartPattern;
  anchor: { x: number; y: number };
  viewport: { width: number; height: number };
  offset: OverlayOffset;
  onOffsetChange: (next: OverlayOffset) => void;
  onHoverChange?: (hovering: boolean) => void;
  onDragChange?: (dragging: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; orig: OverlayOffset } | null>(null);
  const [pos, setPos] = useState(() => {
    const size = { width: PATTERN_CARD_WIDTH, height: PATTERN_CARD_HEIGHT };
    return applyOverlayOffset(
      clampOverlayPoint(placePatternTooltip(anchor, size, viewport), size, viewport),
      offset,
      size,
      viewport,
    );
  });
  const card = patternHelpCard(pattern);

  useEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    const size = { width: box?.width || PATTERN_CARD_WIDTH, height: box?.height || PATTERN_CARD_HEIGHT };
    setPos(
      applyOverlayOffset(
        clampOverlayPoint(placePatternTooltip(anchor, size, viewport), size, viewport),
        offset,
        size,
        viewport,
      ),
    );
  }, [anchor, offset, pattern, viewport]);

  const forming = card.status !== "Triggered";
  return (
    <div
      ref={ref}
      role="tooltip"
      data-pattern-hover-card={pattern.id}
      className="pointer-events-auto absolute z-40 w-[360px] overflow-y-auto rounded-md border border-zinc-500 bg-zinc-950/95 p-3.5 text-sm text-zinc-100 shadow-lg"
      style={{
        left: pos.left,
        top: pos.top,
        maxHeight: Math.max(120, viewport.height - 16),
        maxWidth: Math.max(160, viewport.width - 16),
        colorScheme: "dark",
      }}
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => {
        if (dragRef.current) return;
        onHoverChange?.(false);
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div
        data-pattern-card-drag
        className="flex cursor-grab items-start justify-between gap-2 active:cursor-grabbing"
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const handle = event.currentTarget;
          handle.setPointerCapture(event.pointerId);
          dragRef.current = { startX: event.clientX, startY: event.clientY, orig: offset };
          onHoverChange?.(true);
          onDragChange?.(true);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag) return;
          event.preventDefault();
          event.stopPropagation();
          onOffsetChange(overlayDragOffset(drag.orig, { x: drag.startX, y: drag.startY }, { x: event.clientX, y: event.clientY }));
        }}
        onPointerUp={(event) => {
          dragRef.current = null;
          onDragChange?.(false);
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={(event) => {
          dragRef.current = null;
          onDragChange?.(false);
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
        }}
      >
        <div className="text-base font-semibold leading-6 text-zinc-50">{card.title}</div>
        <span
          className={
            "shrink-0 rounded border px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide " +
            (forming ? "border-amber-300/80 bg-amber-950/70 text-amber-100" : "border-emerald-300/80 bg-emerald-950/70 text-emerald-100")
          }
        >
          {pattern.invalidatedAfter ? "Broke Inv" : pattern.targetReached ? "Target Hit" : card.status}
        </span>
      </div>
      <div className="mt-1 text-xs uppercase tracking-wide text-zinc-300">Shape Fit {card.fit}</div>
      {card.shapeFlags.length > 0 ? (
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-amber-200">
          {card.shapeFlags.map((flag) => (
            <li key={flag}>{flag}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs leading-5 text-zinc-300">No secondary shape flags.</p>
      )}
      {card.historical ? <p className="mt-2 leading-5 text-amber-200">{card.historical}</p> : null}
      <Section title="Why it drew this" body={card.why} />
      <Section title="What it expects" body={card.expects} />
      <Section title="Reliability / Shape Fit" body={card.reliability} />
      <p className="mt-2 leading-5 text-zinc-300">{card.fitNote}</p>
    </div>
  );
}

function Section({ title, body }: { title: string; body: string }) {
  return (
    <div className="mt-2.5">
      <div className="text-xs font-semibold uppercase tracking-wide text-zinc-300">{title}</div>
      <p className="mt-1 leading-5 text-zinc-200">{body}</p>
    </div>
  );
}
