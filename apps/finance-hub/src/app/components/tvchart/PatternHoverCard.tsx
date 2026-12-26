"use client";

import { useEffect, useRef, useState } from "react";

import { patternHelpCard, placePatternTooltip } from "@/lib/charts/patternHelp";
import type { ChartPattern } from "@/lib/charts/patterns";

const CARD_WIDTH = 312;
const CARD_HEIGHT = 320;

export function PatternHoverCard({
  pattern,
  anchor,
  viewport,
}: {
  pattern: ChartPattern;
  anchor: { x: number; y: number };
  viewport: { width: number; height: number };
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState(() =>
    placePatternTooltip(anchor, { width: CARD_WIDTH, height: CARD_HEIGHT }, viewport),
  );
  const card = patternHelpCard(pattern);

  useEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    setPos(
      placePatternTooltip(
        anchor,
        { width: box?.width || CARD_WIDTH, height: box?.height || CARD_HEIGHT },
        viewport,
      ),
    );
  }, [anchor, pattern, viewport]);

  const forming = card.status !== "Triggered";
  return (
    <div
      ref={ref}
      role="tooltip"
      data-pattern-hover-card={pattern.id}
      className="pointer-events-none absolute z-40 w-[312px] rounded-md border border-zinc-500 bg-zinc-950/95 p-3 text-xs text-zinc-100 shadow-lg"
      style={{ left: pos.left, top: pos.top, colorScheme: "dark" }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-semibold leading-5 text-zinc-50">{card.title}</div>
        <span
          className={
            "shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide " +
            (forming ? "border-amber-300/80 bg-amber-950/70 text-amber-100" : "border-emerald-300/80 bg-emerald-950/70 text-emerald-100")
          }
        >
          {pattern.invalidatedAfter ? "Broke Inv" : pattern.targetReached ? "Target Hit" : card.status}
        </span>
      </div>
      <div className="mt-1 text-[10px] uppercase tracking-wide text-zinc-300">Pattern Fit {card.fit}</div>
      {card.historical ? <p className="mt-2 leading-4 text-amber-200">{card.historical}</p> : null}
      <Section title="Why it drew this" body={card.why} />
      <Section title="What it expects" body={card.expects} />
      <Section title="Reliability / Pattern Fit" body={card.reliability} />
      <p className="mt-2 leading-4 text-zinc-300">{card.fitNote}</p>
    </div>
  );
}

function Section({ title, body }: { title: string; body: string }) {
  return (
    <div className="mt-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-300">{title}</div>
      <p className="mt-1 leading-4 text-zinc-200">{body}</p>
    </div>
  );
}
