"use client";

import { patternAlertTone, patternSignalCard } from "@/lib/charts/patternHelp";
import { patternDirection, patternFitScore, type ChartPattern } from "@/lib/charts/patterns";

export function PatternSignalCard({
  pattern,
  onDismiss,
}: {
  pattern: ChartPattern;
  onDismiss: () => void;
}) {
  const card = patternSignalCard(pattern);
  const tone = patternAlertTone(patternDirection(pattern), pattern.target, pattern.breakout);
  const toneClass =
    tone === "bearish"
      ? "border-red-400 bg-zinc-950 text-zinc-50 shadow-[0_0_32px_rgba(248,113,113,0.62)]"
      : tone === "bullish"
        ? "border-emerald-300 bg-zinc-950 text-zinc-50 shadow-[0_0_32px_rgba(52,211,153,0.62)]"
        : "border-amber-200 bg-zinc-950 text-zinc-50 shadow-[0_0_28px_rgba(251,191,36,0.45)]";
  const kickerClass = tone === "bearish" ? "text-red-200" : tone === "bullish" ? "text-emerald-200" : "text-amber-200";
  const pulseClass = tone === "bearish" ? "bg-red-300" : tone === "bullish" ? "bg-emerald-300" : "bg-amber-300";
  return (
    <div
      role="alertdialog"
      aria-labelledby={`pattern-signal-title-${pattern.id}`}
      aria-describedby={`pattern-signal-body-${pattern.id}`}
      data-pattern-fresh-alert={pattern.id}
      data-pattern-alert-tone={tone}
      className={"pointer-events-auto absolute bottom-14 right-16 z-30 w-[min(400px,calc(100%-5.5rem))] rounded-lg border-2 p-4 shadow-2xl " + toneClass}
      style={{ colorScheme: "dark" }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className={"text-[11px] font-bold uppercase tracking-[0.16em] " + kickerClass}>
            {card.kicker}
          </div>
          <h2 id={`pattern-signal-title-${pattern.id}`} className="mt-1 text-xl font-semibold leading-6 text-zinc-50">
            {card.formation}
          </h2>
          <p className="mt-1 text-sm font-medium text-zinc-200">{card.direction}</p>
          <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-zinc-300">Shape Fit {patternFitScore(pattern.score)}</p>
          {(pattern.shapeFlags ?? []).length > 0 ? (
            <p className="mt-1 text-xs leading-5 text-amber-200">{(pattern.shapeFlags ?? []).join(" · ")}</p>
          ) : null}
        </div>
        <span
          className={
            "mt-0.5 h-3 w-3 shrink-0 animate-pulse rounded-full " + pulseClass
          }
          aria-hidden="true"
        />
      </div>
      <dl id={`pattern-signal-body-${pattern.id}`} className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">{card.breakoutLabel}</dt>
          <dd className="mt-0.5 font-semibold text-amber-200">{card.breakout}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Measured target</dt>
          <dd className="mt-0.5 font-semibold text-emerald-300">{card.target}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Invalidation</dt>
          <dd className="mt-0.5 font-semibold text-red-300">{card.invalidation}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Timing</dt>
          <dd className="mt-0.5 font-semibold text-zinc-100">{card.timing}</dd>
        </div>
      </dl>
      <button
        type="button"
        className="mt-4 h-9 w-full rounded-md border border-zinc-300 bg-zinc-900 text-sm font-semibold text-zinc-50 hover:bg-zinc-800"
        onClick={onDismiss}
      >
        Dismiss
      </button>
    </div>
  );
}
