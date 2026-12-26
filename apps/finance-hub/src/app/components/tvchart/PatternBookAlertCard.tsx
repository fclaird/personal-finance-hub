"use client";

import { patternAlertTone } from "@/lib/charts/patternHelp";

export type PatternBookAlertView = {
  patternId: string;
  symbol: string;
  interval: string;
  formation: string;
  status: string;
  direction: string;
  breakout: number;
  target: number;
  targetPct: number;
  invalidation: number;
};

function intervalLabel(interval: string): string {
  if (interval === "1wk") return "Weekly";
  if (interval === "1d") return "Daily";
  return interval;
}

function money(value: number): string {
  return `$${value.toFixed(2)}`;
}

function pct(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
}

export function PatternBookAlertCard({
  alert,
  remaining,
  onViewChart,
  onDismissToday,
  onConfirmClose,
}: {
  alert: PatternBookAlertView;
  remaining: number;
  onViewChart: () => void;
  onDismissToday: () => void;
  onConfirmClose: () => void;
}) {
  const tone = patternAlertTone(alert.direction, alert.target, alert.breakout);
  const toneClass =
    tone === "bearish"
      ? "border-red-400 bg-zinc-950 shadow-[0_0_42px_rgba(248,113,113,0.62)]"
      : tone === "bullish"
        ? "border-emerald-300 bg-zinc-950 shadow-[0_0_42px_rgba(52,211,153,0.62)]"
        : "border-amber-200 bg-zinc-950 shadow-[0_0_36px_rgba(251,191,36,0.55)]";
  const kickerClass = tone === "bearish" ? "text-red-200" : tone === "bullish" ? "text-emerald-200" : "text-amber-200";
  const bias = tone === "bearish" ? "Bearish" : tone === "bullish" ? "Bullish" : "Neutral";
  return (
    <div
      role="alertdialog"
      aria-labelledby="pattern-book-alert-title"
      data-pattern-book-alert={alert.patternId}
      data-pattern-alert-tone={tone}
      className={`pointer-events-auto absolute inset-x-4 top-16 z-50 mx-auto w-[min(560px,calc(100%-2rem))] rounded-xl border-2 p-5 text-zinc-50 ${toneClass}`}
      style={{ colorScheme: "dark" }}
    >
      <div className={`text-[12px] font-bold uppercase tracking-[0.18em] ${kickerClass}`}>Book pattern alert</div>
      <h2 id="pattern-book-alert-title" className="mt-2 text-3xl font-semibold leading-8 text-zinc-50">
        {alert.symbol} · {alert.formation}
      </h2>
      <p className="mt-2 text-base font-medium text-zinc-100">
        {intervalLabel(alert.interval)} · {alert.status} · {bias}
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Breakout</dt>
          <dd className={`mt-1 text-lg font-semibold ${kickerClass}`}>{money(alert.breakout)}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Measured target</dt>
          <dd className="mt-1 text-lg font-semibold text-emerald-300">
            {money(alert.target)} ({pct(alert.targetPct)})
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Invalidation</dt>
          <dd className="mt-1 text-lg font-semibold text-red-300">{money(alert.invalidation)}</dd>
        </div>
      </dl>
      {remaining > 1 ? <p className="mt-3 text-sm text-zinc-300">{remaining - 1} more alert{remaining - 1 === 1 ? "" : "s"} for this ticker.</p> : null}
      <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <button
          type="button"
          className="h-11 rounded-md border border-cyan-200 bg-cyan-950 text-sm font-semibold text-cyan-50 hover:bg-cyan-900"
          onClick={onViewChart}
        >
          View Chart
        </button>
        <button
          type="button"
          className="h-11 rounded-md border border-zinc-300 bg-zinc-900 text-sm font-semibold text-zinc-50 hover:bg-zinc-800"
          onClick={onDismissToday}
        >
          Dismiss for today
        </button>
        <button
          type="button"
          className="h-11 rounded-md border border-amber-200 bg-amber-950 text-sm font-semibold text-amber-50 hover:bg-amber-900"
          onClick={onConfirmClose}
        >
          Confirm & Close
        </button>
      </div>
    </div>
  );
}
