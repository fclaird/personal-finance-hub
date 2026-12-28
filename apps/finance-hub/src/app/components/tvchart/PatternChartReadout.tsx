"use client";

import { patternStepperLabel } from "@/lib/charts/patternView";

const chip =
  "rounded border border-zinc-400 bg-zinc-900 px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-zinc-50 hover:bg-zinc-800";

export function PatternChartReadout({
  text,
  index,
  count,
  muted,
  bubblesHidden,
  onStep,
  onToggleMute,
  onToggleBubbles,
}: {
  text: string;
  index: number;
  count: number;
  muted: boolean;
  bubblesHidden: boolean;
  onStep: (delta: number) => void;
  onToggleMute: () => void;
  onToggleBubbles: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <div className="flex shrink-0 items-center gap-0.5" data-pattern-stepper>
        <button
          type="button"
          className={chip}
          aria-label="Previous pattern"
          data-pattern-step="prev"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onStep(-1);
          }}
        >
          ◀
        </button>
        <span className="min-w-[2.4rem] text-center text-[11px] font-semibold tabular-nums text-zinc-100" data-pattern-step-label>
          {patternStepperLabel(index, count)}
        </span>
        <button
          type="button"
          className={chip}
          aria-label="Next pattern"
          data-pattern-step="next"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onStep(1);
          }}
        >
          ▶
        </button>
      </div>
      <span className="min-w-0 truncate" data-pattern-readout-text>
        {text}
      </span>
      <button
        type="button"
        className={chip}
        data-pattern-mute
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onToggleMute();
        }}
      >
        {muted ? "Unmute" : "Mute"}
      </button>
      <button
        type="button"
        className={chip}
        data-pattern-bubbles
        aria-pressed={!bubblesHidden}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onToggleBubbles();
        }}
      >
        {bubblesHidden ? "Bubbles" : "Hide bubbles"}
      </button>
    </div>
  );
}
