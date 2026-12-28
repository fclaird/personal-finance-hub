"use client";

import {
  mutedPatternKindOptions,
  toggleMutedId,
  toggleMutedKind,
  type PatternMuteState,
} from "@/lib/charts/patternMute";
import { patternLabel, type ChartPattern, type PatternKind } from "@/lib/charts/patterns";

export function PatternMutePopup({
  open,
  state,
  detected,
  onChange,
  onClose,
}: {
  open: boolean;
  state: PatternMuteState;
  detected: readonly Pick<ChartPattern, "id" | "kind">[];
  onChange: (next: PatternMuteState) => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 md:items-center"
      data-pattern-mute-popup
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pattern-mute-title"
        className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-lg border border-zinc-400 bg-zinc-950 p-4 text-sm text-zinc-100 shadow-xl"
        style={{ colorScheme: "dark" }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="pattern-mute-title" className="text-base font-semibold text-zinc-50">
              Mute patterns
            </h2>
            <p className="mt-1 text-xs text-zinc-300">Muted formations stay hidden on the chart and in alerts until you show them.</p>
          </div>
          <button type="button" className="rounded border border-zinc-400 bg-zinc-900 px-2 py-1 text-xs text-zinc-100" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-zinc-300">Pattern types</div>
        <ul className="mt-1 divide-y divide-zinc-800 rounded border border-zinc-700">
          {mutedPatternKindOptions().map((row) => {
            const muted = state.kinds.includes(row.kind);
            return (
              <li key={row.kind} className="flex items-center justify-between gap-2 px-2 py-1.5">
                <span>{row.label}</span>
                <button
                  type="button"
                  className={
                    "rounded border px-2 py-0.5 text-xs " +
                    (muted ? "border-amber-300 bg-amber-950 text-amber-100" : "border-zinc-400 bg-zinc-900 text-zinc-100")
                  }
                  onClick={() => onChange(toggleMutedKind(state, row.kind as PatternKind))}
                >
                  {muted ? "Unmute" : "Mute"}
                </button>
              </li>
            );
          })}
        </ul>
        {detected.length > 0 ? (
          <>
            <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-zinc-300">Detected on this chart</div>
            <ul className="mt-1 divide-y divide-zinc-800 rounded border border-zinc-700">
              {detected.map((pattern) => {
                const muted = state.ids.includes(pattern.id);
                return (
                  <li key={pattern.id} className="flex items-center justify-between gap-2 px-2 py-1.5">
                    <span className="truncate">
                      {patternLabel(pattern.kind)} · {pattern.id}
                    </span>
                    <button
                      type="button"
                      className={
                        "rounded border px-2 py-0.5 text-xs " +
                        (muted ? "border-amber-300 bg-amber-950 text-amber-100" : "border-zinc-400 bg-zinc-900 text-zinc-100")
                      }
                      onClick={() => onChange(toggleMutedId(state, pattern.id))}
                    >
                      {muted ? "Unmute" : "Mute"}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
