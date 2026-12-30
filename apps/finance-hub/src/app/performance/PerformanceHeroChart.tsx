"use client";

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { PerformanceChartMarkers } from "@/app/performance/PerformanceChartMarkers";
import { PERF_CARD, PERF_LABEL, PERF_PILL, PERF_PILL_ACTIVE } from "@/app/performance/performanceUi";
import { formatRangeReturn } from "@/lib/companyOverview/format";
import { filletLinearCurve } from "@/lib/charts/curveFilletLinear";
import {
  axisTickFromPlotValue,
  type DisplayMode,
  type YFitMode,
  type YScaleMode,
} from "@/lib/performance/chartScale";
import { PERFORMANCE_RANGE_KEYS, type PerformanceRangeKey } from "@/lib/performance/timeframeReturns";
import { PORTFOLIO_LINE_COLOR } from "@/lib/market/performanceBenchmarks";
import { posNegClass } from "@/lib/terminal/colors";

export type OverlaySeries = {
  id: string;
  label: string;
  color: string;
  dash: string;
};

export type HeroChartRow = {
  asOf: string;
  asOfLabel: string;
  seqIndex: number;
  portfolioPlot: number | null;
  portfolioDisplay: number | null;
  portfolioRaw: number | null;
  overlays: Record<string, number | null>;
  overlayDisplay: Record<string, number | null>;
};

function formatAxisTick(value: number, mode: DisplayMode, scale: YScaleMode, maskUsd: boolean): string {
  const display = axisTickFromPlotValue(value, mode, scale);
  if (mode === "pct") return `${display >= 0 ? "+" : ""}${display.toFixed(1)}%`;
  if (maskUsd) return "XXXXX";
  if (mode === "indexed") return `$${Math.round(display).toLocaleString()}`;
  if (Math.abs(display) >= 1_000_000) return `$${(display / 1_000_000).toFixed(2)}M`;
  if (Math.abs(display) >= 1_000) return `$${(display / 1_000).toFixed(0)}k`;
  return `$${display.toFixed(0)}`;
}

function formatOverlayTick(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
}

export function PerformanceHeroChart({
  rows,
  overlays,
  range,
  rangeReturns,
  onRangeChange,
  displayMode,
  scaleMode,
  fitMode,
  onDisplayMode,
  onScaleMode,
  onFitMode,
  showMarkers,
  onShowMarkers,
  logBlocked,
  dualAxis,
  privacyMasked,
  loading,
  emptyMessage,
  yDomain,
}: {
  rows: HeroChartRow[];
  overlays: OverlaySeries[];
  range: PerformanceRangeKey;
  rangeReturns: Record<PerformanceRangeKey, number | null>;
  onRangeChange: (range: PerformanceRangeKey) => void;
  displayMode: DisplayMode;
  scaleMode: YScaleMode;
  fitMode: YFitMode;
  onDisplayMode: (mode: DisplayMode) => void;
  onScaleMode: (mode: YScaleMode) => void;
  onFitMode: (mode: YFitMode) => void;
  showMarkers: boolean;
  onShowMarkers: (next: boolean) => void;
  logBlocked: boolean;
  dualAxis: boolean;
  privacyMasked: boolean;
  loading: boolean;
  emptyMessage: string | null;
  yDomain: [number, number] | ["auto", "auto"];
}) {
  const seqLabelByIndex = new Map(rows.map((row) => [row.seqIndex, row.asOfLabel]));
  const lastReturn = rangeReturns[range];
  const up = lastReturn == null ? true : lastReturn >= 0;
  const fill = up ? "rgba(63,230,217,0.22)" : "rgba(244,63,94,0.22)";
  const stroke = up ? PORTFOLIO_LINE_COLOR : "#fb7185";
  const chartRows = rows.map((row) => ({
    ...row,
    ...Object.fromEntries(overlays.map((overlay) => [overlay.id, row.overlays[overlay.id] ?? null])),
  }));

  return (
    <div className={PERF_CARD}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-zinc-50">Portfolio performance</div>
          <div className={"mt-1 text-sm font-semibold tabular-nums " + posNegClass(lastReturn)}>
            Value change {formatRangeReturn(lastReturn)} · {range}
          </div>
        </div>
        <div className="flex flex-wrap gap-2" role="toolbar" aria-label="Chart scale controls">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Y-axis scale">
            {(["linear", "log"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={scaleMode === mode}
                onClick={() => onScaleMode(mode)}
                className={scaleMode === mode ? PERF_PILL_ACTIVE : PERF_PILL}
              >
                {mode === "linear" ? "Linear" : "Log"}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Display mode">
            {(
              [
                ["pct", "% Return"],
                ["indexed", "Indexed ($10k)"],
                ["value", "$ Value"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={displayMode === id}
                onClick={() => onDisplayMode(id)}
                className={displayMode === id ? PERF_PILL_ACTIVE : PERF_PILL}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Y-axis fit">
            {(
              [
                ["auto", "Auto-fit"],
                ["zero", "Zero-based"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={fitMode === id}
                onClick={() => onFitMode(id)}
                className={fitMode === id ? PERF_PILL_ACTIVE : PERF_PILL}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={showMarkers}
            onClick={() => onShowMarkers(!showMarkers)}
            className={showMarkers ? PERF_PILL_ACTIVE : PERF_PILL}
          >
            Markers
          </button>
        </div>
      </div>

      {logBlocked ? (
        <p className="mt-2 text-xs text-amber-200">Log scale needs positive plotted values. Showing the linear axis until the window stays above zero.</p>
      ) : null}

      {loading ? (
        <p className="mt-4 text-sm text-zinc-300">Loading chart…</p>
      ) : emptyMessage ? (
        <p className="mt-4 text-sm text-zinc-300">{emptyMessage}</p>
      ) : (
        <div className="mt-3 h-80 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={320} initialDimension={{ width: 640, height: 320 }}>
            <ComposedChart data={chartRows}>
              <CartesianGrid stroke="rgba(212,212,216,0.18)" strokeDasharray="3 3" />
              <XAxis
                type="number"
                dataKey="seqIndex"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(i) => seqLabelByIndex.get(Number(i)) ?? ""}
                tick={{ fill: "#e4e4e7", fontSize: 11 }}
                interval="preserveStartEnd"
              />
              <YAxis
                yAxisId="left"
                scale={scaleMode === "log" && !logBlocked ? "log" : "linear"}
                domain={yDomain}
                tick={{ fill: "#e4e4e7", fontSize: 11 }}
                tickFormatter={(v) => formatAxisTick(Number(v), displayMode, logBlocked ? "linear" : scaleMode, privacyMasked)}
                width={64}
              />
              {dualAxis ? (
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fill: "#e4e4e7", fontSize: 11 }}
                  tickFormatter={(v) => formatOverlayTick(Number(v))}
                  width={52}
                />
              ) : null}
              <Tooltip
                cursor={{ stroke: "#d4d4d8", strokeDasharray: "3 3" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as HeroChartRow;
                  return (
                    <div className="rounded-lg border border-zinc-400 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 shadow-md">
                      <div className="font-medium text-zinc-50">{row.asOfLabel}</div>
                      <div className="mt-1 space-y-0.5">
                        <div style={{ color: PORTFOLIO_LINE_COLOR }}>
                          Portfolio: {formatRangeReturn(row.portfolioDisplay)}
                          {row.portfolioRaw != null && !privacyMasked
                            ? ` · $${row.portfolioRaw.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                            : ""}
                        </div>
                        {overlays.map((overlay) => {
                          const value = row.overlayDisplay[overlay.id];
                          const alpha =
                            row.portfolioDisplay != null && value != null ? row.portfolioDisplay - value : null;
                          return (
                            <div key={overlay.id} style={{ color: overlay.color }}>
                              {overlay.label}: {formatRangeReturn(value)}
                              {alpha != null ? ` · α ${formatRangeReturn(alpha)}` : ""}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                yAxisId="left"
                type={filletLinearCurve}
                dataKey="portfolioPlot"
                name="Portfolio"
                stroke={stroke}
                strokeWidth={2.75}
                fill={fill}
                dot={false}
                isAnimationActive={false}
              />
              {overlays.map((overlay) => (
                <Line
                  key={overlay.id}
                  yAxisId={dualAxis ? "right" : "left"}
                  type={filletLinearCurve}
                  dataKey={overlay.id}
                  name={overlay.label}
                  stroke={overlay.color}
                  strokeWidth={2.25}
                  strokeDasharray={overlay.dash === "0" ? undefined : overlay.dash}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
              {showMarkers ? (
                <PerformanceChartMarkers points={rows.map((row) => ({ date: row.asOf, x: row.seqIndex }))} />
              ) : null}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-11">
        {PERFORMANCE_RANGE_KEYS.map((key) => {
          const value = rangeReturns[key];
          const active = key === range;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onRangeChange(key)}
              className={
                "rounded-lg border px-2 py-2 text-left " +
                (active ? "border-zinc-100 bg-zinc-700" : "border-zinc-500 bg-zinc-900 hover:bg-zinc-800")
              }
            >
              <div className="text-[11px] font-semibold text-zinc-300">{key}</div>
              <div className="text-[10px] uppercase tracking-wide text-zinc-400">Value change</div>
              <div className={"mt-0.5 text-sm font-semibold tabular-nums " + posNegClass(value)}>
                {formatRangeReturn(value)}
              </div>
            </button>
          );
        })}
      </div>
      <p className={PERF_LABEL + " mt-2"}>A dash means tracked history does not cover that window.</p>
    </div>
  );
}
