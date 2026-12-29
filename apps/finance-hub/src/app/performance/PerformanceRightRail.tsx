"use client";

import { PERF_LABEL } from "@/app/performance/performanceUi";
import { formatMaybeNumber, formatMaybePct, formatRangeReturn } from "@/lib/companyOverview/format";
import { formatSignedUsd2 } from "@/lib/format";
import type { PeriodSummaryStats } from "@/lib/performance/periodStats";
import { posNegClass } from "@/lib/terminal/colors";

export type ScoreboardRow = {
  id: string;
  label: string;
  color: string;
  enabled: boolean;
  returnPct: number | null;
  alphaPct: number | null;
};

function Stat({ label, value, tone }: { label: string; value: string; tone?: number | null }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-zinc-800 py-1.5">
      <dt className={PERF_LABEL}>{label}</dt>
      <dd className={"text-sm tabular-nums text-zinc-50 " + posNegClass(tone)}>{value}</dd>
    </div>
  );
}

export function PerformanceRightRail({
  collapsed,
  onToggle,
  rows,
  onToggleBenchmark,
  stats,
  privacyMasked,
  primaryBenchmarkLabel,
  cashFlowHistoryPresent,
  valueChangePct,
}: {
  collapsed: boolean;
  onToggle: () => void;
  rows: ScoreboardRow[];
  onToggleBenchmark: (id: string) => void;
  stats: PeriodSummaryStats;
  privacyMasked: boolean;
  primaryBenchmarkLabel: string;
  cashFlowHistoryPresent?: boolean;
  valueChangePct?: number | null;
}) {
  return (
    <aside
      className={
        "flex shrink-0 flex-col border-zinc-500 bg-[#0a0a0a] " +
        (collapsed
          ? "w-full border-t lg:w-12 lg:border-l lg:border-t-0"
          : "w-full border-t lg:sticky lg:top-0 lg:h-[calc(100dvh-2.5rem)] lg:w-[300px] lg:border-l lg:border-t-0")
      }
    >
      {collapsed ? (
        <button
          type="button"
          onClick={onToggle}
          className="flex h-10 w-full items-center justify-center border-b border-zinc-600 bg-zinc-900 text-xs font-semibold text-zinc-100 lg:h-full lg:border-b-0 lg:[writing-mode:vertical-rl]"
        >
          Show scoreboard
        </button>
      ) : (
        <div className="flex items-center justify-between border-b border-zinc-600 px-3 py-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Scoreboard</span>
          <button
            type="button"
            onClick={onToggle}
            className="rounded border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-100"
          >
            Hide
          </button>
        </div>
      )}
      {collapsed ? null : (
        <>
          <div className="max-h-72 overflow-y-auto lg:max-h-[42vh]">
            <div className="border-b border-zinc-700 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-300">
              Benchmarks
            </div>
            <ul>
              {rows.map((row) => (
                <li key={row.id} className="border-b border-zinc-800 px-3 py-2">
                  <label className="flex cursor-pointer items-start justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold" style={{ color: row.color }}>
                      <input
                        type="checkbox"
                        checked={row.enabled}
                        onChange={() => onToggleBenchmark(row.id)}
                        className="h-3.5 w-3.5 accent-cyan-300"
                      />
                      {row.label}
                    </span>
                    <span className="text-right">
                      <div className={"text-sm tabular-nums " + posNegClass(row.returnPct)}>{formatRangeReturn(row.returnPct)}</div>
                      <div className={"text-[11px] tabular-nums " + posNegClass(row.alphaPct)}>
                        α {formatRangeReturn(row.alphaPct)}
                      </div>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-zinc-600 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Period summary</div>
            <dl className="mt-2">
              <Stat label="TWR" value={formatMaybePct(stats.twrPct, 2, true)} />
              <Stat label="MWR" value={formatMaybePct(stats.mwrPct, 2, true)} />
              <Stat
                label="Dollar gain"
                value={stats.dollarGain == null ? "—" : formatSignedUsd2(stats.dollarGain, { mask: privacyMasked })}
                tone={stats.dollarGain}
              />
              <Stat
                label="Value change"
                value={formatRangeReturn(valueChangePct ?? stats.periodReturnPct)}
                tone={valueChangePct ?? stats.periodReturnPct}
              />
              <Stat label="Max drawdown" value={formatRangeReturn(stats.maxDrawdownPct)} tone={stats.maxDrawdownPct} />
              <Stat label="Volatility" value={formatMaybePct(stats.volatilityPct, 2, true)} />
              <Stat label="Sharpe" value={formatMaybeNumber(stats.sharpe, 2)} />
              <Stat label="Sortino" value={formatMaybeNumber(stats.sortino, 2)} />
              <Stat label={`Beta vs ${primaryBenchmarkLabel}`} value={formatMaybeNumber(stats.beta, 2)} />
              <Stat label="Best day" value={formatRangeReturn(stats.bestDayPct)} tone={stats.bestDayPct} />
              <Stat label="Worst day" value={formatRangeReturn(stats.worstDayPct)} tone={stats.worstDayPct} />
              <Stat label="Win rate" value={formatMaybePct(stats.winRatePct, 1, true)} />
            </dl>
            <p className="mt-3 text-xs leading-5 text-zinc-300">
              {cashFlowHistoryPresent
                ? "TWR is cash-flow-adjusted and chain-linked. MWR is the annualized XIRR of the same external deposits and withdrawals. Other figures use the cash-flow-adjusted path when history is present."
                : "TWR and MWR stay blank because cash-flow history is not available for this window. Other figures come from the tracked liquidation-value path."}
            </p>
          </div>
        </>
      )}
    </aside>
  );
}
