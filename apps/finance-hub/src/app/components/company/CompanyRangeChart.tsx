"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { COMPANY_CARD, COMPANY_INPUT } from "@/app/components/company/companyUi";
import { PERF_PILL, PERF_PILL_ACTIVE } from "@/app/performance/performanceUi";
import { formatRangeReturn } from "@/lib/companyOverview/format";
import {
  RANGE_KEYS,
  rangeReturnPct,
  sliceBarsForRange,
  type PriceBar,
  type RangeKey,
} from "@/lib/companyOverview/rangeReturns";
import {
  COMPARE_LINE_COLORS,
  buildMultiSecurityComparison,
  buildRangeComparison,
  overlayAlphaPct,
  overlayCatalog,
  symbolsForOverlays,
} from "@/lib/companyOverview/rangeBenchmarks";
import {
  MAX_CUSTOM_BENCHMARKS,
  parseCustomBenchmarkSymbol,
  type OverlayBenchmarkId,
} from "@/lib/market/performanceBenchmarks";
import {
  plotValueForScale,
  seriesHasNonPositive,
  yAxisDomain,
  type YScaleMode,
} from "@/lib/performance/chartScale";
import { posNegClass } from "@/lib/terminal/colors";

const BENCH_PREF_KEY = "fh.company.benchmarks.v1";
const CUSTOM_PREF_KEY = "fh.company.customBenchmarks.v1";
const SCALE_PREF_KEY = "fh.company.rangeScale.v1";

type ExtraSeries = { symbol: string; bars: PriceBar[] };

const seriesCache = new Map<string, PriceBar[]>();

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function loadBenchmarkBars(symbols: string[]): Promise<Record<string, PriceBar[]>> {
  const missing = symbols.filter((symbol) => !seriesCache.has(symbol));
  if (missing.length > 0) {
    const resp = await fetch(`/api/terminal/company-benchmarks?symbols=${encodeURIComponent(missing.join(","))}`, {
      cache: "no-store",
    });
    const json = (await resp.json()) as { ok?: boolean; series?: Record<string, PriceBar[]> };
    if (json.ok && json.series) {
      for (const [symbol, bars] of Object.entries(json.series)) seriesCache.set(symbol, bars);
    }
  }
  const out: Record<string, PriceBar[]> = {};
  for (const symbol of symbols) out[symbol] = seriesCache.get(symbol) ?? [];
  return out;
}

export function CompanyRangeChart({
  bars,
  range,
  onRangeChange,
  symbol,
  extraSeries = [],
}: {
  bars: PriceBar[];
  range: RangeKey;
  onRangeChange: (range: RangeKey) => void;
  symbol?: string;
  extraSeries?: ExtraSeries[];
}) {
  const compareMode = extraSeries.length > 0;
  const [scaleMode, setScaleMode] = useState<YScaleMode>("linear");
  const [enabledIds, setEnabledIds] = useState<OverlayBenchmarkId[]>([]);
  const [customSymbols, setCustomSymbols] = useState<string[]>([]);
  const [customDraft, setCustomDraft] = useState("");
  const [benchBars, setBenchBars] = useState<Record<string, PriceBar[]>>({});
  const [benchLoading, setBenchLoading] = useState(false);
  const prefsReady = useRef(false);

  useEffect(() => {
    setEnabledIds(readJson<OverlayBenchmarkId[]>(BENCH_PREF_KEY, []));
    setCustomSymbols(readJson<string[]>(CUSTOM_PREF_KEY, []));
    const savedScale = typeof window !== "undefined" ? window.localStorage.getItem(SCALE_PREF_KEY) : null;
    if (savedScale === "log" || savedScale === "linear") setScaleMode(savedScale);
    prefsReady.current = true;
  }, []);

  useEffect(() => {
    if (!prefsReady.current) return;
    try {
      window.localStorage.setItem(BENCH_PREF_KEY, JSON.stringify(enabledIds));
      window.localStorage.setItem(CUSTOM_PREF_KEY, JSON.stringify(customSymbols));
      window.localStorage.setItem(SCALE_PREF_KEY, scaleMode);
    } catch {
      /* ignore quota */
    }
  }, [customSymbols, enabledIds, scaleMode]);

  const catalog = useMemo(() => overlayCatalog(customSymbols), [customSymbols]);
  const enabled = useMemo(() => new Set(enabledIds), [enabledIds]);
  const activeOverlays = catalog.filter((item) => enabled.has(item.id));
  const neededSymbols = useMemo(() => symbolsForOverlays(enabledIds, catalog), [catalog, enabledIds]);

  useEffect(() => {
    if (neededSymbols.length === 0) {
      setBenchBars({});
      return;
    }
    let cancel = false;
    setBenchLoading(true);
    void loadBenchmarkBars(neededSymbols)
      .then((series) => {
        if (!cancel) setBenchBars(series);
      })
      .catch(() => {
        if (!cancel) setBenchBars({});
      })
      .finally(() => {
        if (!cancel) setBenchLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, [neededSymbols.join(",")]);

  const slice = useMemo(() => sliceBarsForRange(bars, range), [bars, range]);
  const ret = useMemo(() => rangeReturnPct(bars, range), [bars, range]);
  const overlayOn = activeOverlays.length > 0;
  const pctMode = overlayOn || compareMode;

  const seriesBySymbol = useMemo(() => {
    const next: Record<string, PriceBar[]> = { ...benchBars };
    if (symbol) next[symbol] = bars;
    for (const extra of extraSeries) next[extra.symbol] = extra.bars;
    return next;
  }, [bars, benchBars, extraSeries, symbol]);

  const comparison = useMemo(() => {
    if (!pctMode) return null;
    if (compareMode && symbol) {
      const symbols = [symbol, ...extraSeries.map((item) => item.symbol)];
      return buildMultiSecurityComparison({
        primary: symbol,
        symbols,
        seriesBySymbol,
        range,
      });
    }
    return buildRangeComparison({
      securityBars: bars,
      range,
      overlayIds: activeOverlays.map((item) => item.id),
      seriesBySymbol,
    });
  }, [activeOverlays, bars, compareMode, extraSeries, pctMode, range, seriesBySymbol, symbol]);

  const displayMode = pctMode ? "pct" : "value";
  const rawPlotted = useMemo(() => {
    if (!pctMode) return slice.map((bar) => bar.close);
    if (compareMode && comparison && "rows" in comparison) {
      const overlaySeries = buildRangeComparison({
        securityBars: bars,
        range,
        overlayIds: activeOverlays.map((item) => item.id),
        seriesBySymbol,
      });
      return comparison.rows.flatMap((row) => {
        const hit = overlaySeries.points.find((point) => point.date === row.date);
        return [
          symbol ? row.returns[symbol] ?? null : null,
          ...extraSeries.map((extra) => row.returns[extra.symbol] ?? null),
          ...activeOverlays.map((overlay) => hit?.overlays[overlay.id] ?? null),
        ];
      });
    }
    if (comparison && "points" in comparison) {
      return comparison.points.flatMap((point) => [
        point.securityPct,
        ...activeOverlays.map((overlay) => point.overlays[overlay.id] ?? null),
      ]);
    }
    return [];
  }, [activeOverlays, bars, compareMode, comparison, extraSeries, pctMode, range, seriesBySymbol, slice, symbol]);
  const logBlocked = scaleMode === "log" && seriesHasNonPositive(rawPlotted, displayMode, "log");
  const plotScale: YScaleMode = logBlocked ? "linear" : scaleMode;

  const chartRows = useMemo(() => {
    if (!pctMode) {
      return slice.map((bar) => ({
        date: bar.date,
        close: bar.close,
        plot: plotValueForScale(bar.close, "value", plotScale),
        securityPct: null as number | null,
        overlays: {} as Record<string, number | null>,
        peers: {} as Record<string, number | null>,
      }));
    }
    if (compareMode && comparison && "rows" in comparison) {
      const overlaySeries = buildRangeComparison({
        securityBars: bars,
        range,
        overlayIds: activeOverlays.map((item) => item.id),
        seriesBySymbol,
      });
      return comparison.rows.map((row) => {
        const overlays: Record<string, number | null> = {};
        const hit = overlaySeries.points.find((point) => point.date === row.date);
        for (const overlay of activeOverlays) overlays[overlay.id] = hit?.overlays[overlay.id] ?? null;
        const peers: Record<string, number | null> = {};
        const next: Record<string, string | number | null> = {
          date: row.date,
          close: symbol ? row.closes[symbol] ?? null : null,
          plot: plotValueForScale(symbol ? row.returns[symbol] ?? null : null, "pct", plotScale),
          securityPct: symbol ? row.returns[symbol] ?? null : null,
        };
        for (const extra of extraSeries) {
          peers[extra.symbol] = row.returns[extra.symbol] ?? null;
          next[`peer:${extra.symbol}`] = plotValueForScale(
            row.returns[extra.symbol] ?? null,
            "pct",
            plotScale,
          );
        }
        for (const overlay of activeOverlays) {
          next[overlay.id] = plotValueForScale(overlays[overlay.id], "pct", plotScale);
        }
        return { ...next, overlays, peers } as {
          date: string;
          close: number | null;
          plot: number | null;
          securityPct: number | null;
          overlays: Record<string, number | null>;
          peers: Record<string, number | null>;
        } & Record<string, unknown>;
      });
    }
    if (comparison && "points" in comparison) {
      return comparison.points.map((point) => {
        const next: Record<string, unknown> = {
          date: point.date,
          close: point.close,
          plot: plotValueForScale(point.securityPct, "pct", plotScale),
          securityPct: point.securityPct,
          overlays: point.overlays,
          peers: {},
        };
        for (const overlay of activeOverlays) {
          next[overlay.id] = plotValueForScale(point.overlays[overlay.id] ?? null, "pct", plotScale);
        }
        return next as {
          date: string;
          close: number | null;
          plot: number | null;
          securityPct: number | null;
          overlays: Record<string, number | null>;
          peers: Record<string, number | null>;
        };
      });
    }
    return [];
  }, [activeOverlays, bars, compareMode, comparison, extraSeries, pctMode, plotScale, range, seriesBySymbol, slice, symbol]);

  const plotted = rawPlotted;
  const yDomain = yAxisDomain(plotted, "auto", displayMode, plotScale, pctMode ? 0 : slice[0]?.close ?? null);

  const headerReturn =
    pctMode && comparison && "securityReturnPct" in comparison
      ? comparison.securityReturnPct
      : pctMode && comparison && "returns" in comparison && symbol
        ? comparison.returns[symbol] ?? ret
        : ret;
  const up = headerReturn == null ? true : headerReturn >= 0;
  const stroke = up ? "#22c55e" : "#f43f5e";
  const fill = up ? "rgba(34,197,94,0.28)" : "rgba(244,63,94,0.28)";

  function toggleBenchmark(id: OverlayBenchmarkId) {
    setEnabledIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function addCustomSymbol() {
    const next = parseCustomBenchmarkSymbol(customDraft);
    if (!next) return;
    setCustomSymbols((prev) => (prev.includes(next) || prev.length >= MAX_CUSTOM_BENCHMARKS ? prev : [...prev, next]));
    setEnabledIds((prev) => {
      const id = `custom:${next}` as OverlayBenchmarkId;
      return prev.includes(id) ? prev : [...prev, id];
    });
    setCustomDraft("");
  }

  const empty = pctMode ? chartRows.length < 2 : slice.length < 2;

  return (
    <div className={COMPANY_CARD}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-zinc-50">{compareMode ? "Range return vs peers" : "Range return"}</div>
          <div className={"mt-1 text-sm font-semibold tabular-nums " + posNegClass(headerReturn)}>
            {formatRangeReturn(headerReturn)}
            {symbol ? ` · ${symbol}` : ""}
          </div>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Y-axis scale">
          {(["linear", "log"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={scaleMode === mode}
              onClick={() => setScaleMode(mode)}
              className={scaleMode === mode ? PERF_PILL_ACTIVE : PERF_PILL}
            >
              {mode === "linear" ? "Linear" : "Log"}
            </button>
          ))}
        </div>
      </div>

      {logBlocked ? (
        <p className="mt-2 text-xs text-amber-200">Log scale needs positive plotted values. Showing the linear axis until the window stays above zero.</p>
      ) : null}

      {empty ? (
        <p className="mt-4 text-sm text-zinc-300">Not enough price history for this range.</p>
      ) : (
        <div className="mt-3 h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={256} initialDimension={{ width: 480, height: 256 }}>
            <ComposedChart data={chartRows}>
              <CartesianGrid stroke="rgba(212,212,216,0.18)" strokeDasharray="3 3" />
              <XAxis dataKey="date" tick={{ fill: "#e4e4e7", fontSize: 11 }} minTickGap={28} />
              <YAxis
                scale={plotScale === "log" ? "log" : "linear"}
                domain={yDomain}
                tick={{ fill: "#e4e4e7", fontSize: 11 }}
                tickFormatter={(v) =>
                  pctMode
                    ? `${Number(v) - (plotScale === "log" ? 100 : 0) >= 0 ? "+" : ""}${(
                        Number(v) - (plotScale === "log" ? 100 : 0)
                      ).toFixed(1)}%`
                    : Number(v).toFixed(0)
                }
                width={pctMode ? 56 : 48}
              />
              {pctMode ? <ReferenceLine y={plotScale === "log" ? 100 : 0} stroke="#d4d4d8" strokeDasharray="4 3" /> : null}
              <Tooltip
                cursor={{ stroke: "#d4d4d8", strokeDasharray: "3 3" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]?.payload as (typeof chartRows)[number];
                  return (
                    <div className="rounded-lg border border-zinc-400 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 shadow-md">
                      <div className="font-medium text-zinc-50">{row.date}</div>
                      <div className="mt-1 space-y-0.5">
                        <div style={{ color: stroke }}>
                          {symbol ?? "Price"}: {row.close != null ? Number(row.close).toFixed(2) : "—"}
                          {row.securityPct != null ? ` · ${formatRangeReturn(row.securityPct)}` : ""}
                        </div>
                        {extraSeries.map((extra, index) => {
                          const value = row.peers[extra.symbol] ?? null;
                          const alpha = overlayAlphaPct(row.securityPct, value);
                          return (
                            <div key={extra.symbol} style={{ color: COMPARE_LINE_COLORS[(index + 1) % COMPARE_LINE_COLORS.length] }}>
                              {extra.symbol}: {formatRangeReturn(value)}
                              {alpha != null ? ` · α ${formatRangeReturn(alpha)}` : ""}
                            </div>
                          );
                        })}
                        {activeOverlays.map((overlay) => {
                          const value = row.overlays[overlay.id] ?? null;
                          const alpha = overlayAlphaPct(row.securityPct, value);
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
                type="monotone"
                dataKey="plot"
                stroke={compareMode ? COMPARE_LINE_COLORS[0] : stroke}
                strokeWidth={2.5}
                fill={compareMode ? "rgba(63,230,217,0.22)" : fill}
                dot={false}
                isAnimationActive={false}
              />
              {extraSeries.map((extra, index) => (
                <Line
                  key={extra.symbol}
                  type="monotone"
                  dataKey={`peer:${extra.symbol}`}
                  name={extra.symbol}
                  stroke={COMPARE_LINE_COLORS[(index + 1) % COMPARE_LINE_COLORS.length]}
                  strokeWidth={2.25}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
              {activeOverlays.map((overlay) => (
                <Line
                  key={overlay.id}
                  type="monotone"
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
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {catalog.map((overlay) => {
          const on = enabled.has(overlay.id);
          return (
            <button
              key={overlay.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggleBenchmark(overlay.id)}
              className={"inline-flex items-center gap-2 rounded-full border bg-zinc-900 px-2.5 py-1 text-sm font-medium " + (on ? "" : "opacity-45")}
              style={{ color: overlay.color, borderColor: overlay.color }}
            >
              {overlay.label}
            </button>
          );
        })}
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            addCustomSymbol();
          }}
        >
          <input
            value={customDraft}
            onChange={(e) => setCustomDraft(e.target.value)}
            placeholder="Custom ticker"
            aria-label="Custom benchmark ticker"
            className={COMPANY_INPUT + " max-w-[9rem]"}
            style={{ colorScheme: "dark" }}
          />
          <button type="submit" className={PERF_PILL}>
            Add
          </button>
        </form>
        {customSymbols.map((item) => (
          <button
            key={item}
            type="button"
            className={PERF_PILL}
            onClick={() => {
              setCustomSymbols((prev) => prev.filter((symbolItem) => symbolItem !== item));
              setEnabledIds((prev) => prev.filter((id) => id !== `custom:${item}`));
            }}
          >
            Remove {item}
          </button>
        ))}
      </div>

      {overlayOn ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {activeOverlays.map((overlay) => {
            const benchRet =
              comparison && "overlayReturns" in comparison
                ? comparison.overlayReturns[overlay.id] ?? null
                : comparison && "rows" in comparison
                  ? chartRows[chartRows.length - 1]?.overlays[overlay.id] ?? null
                  : null;
            const alpha = overlayAlphaPct(headerReturn, benchRet);
            return (
              <div
                key={overlay.id}
                className="rounded-lg border bg-zinc-900 px-2.5 py-1.5 text-xs"
                style={{ borderColor: overlay.color, color: overlay.color }}
              >
                <div className="font-semibold">{overlay.label}</div>
                <div className="tabular-nums text-zinc-100">{formatRangeReturn(benchRet)}</div>
                <div className={"tabular-nums " + posNegClass(alpha)}>α {formatRangeReturn(alpha)}</div>
              </div>
            );
          })}
        </div>
      ) : null}

      {benchLoading ? <p className="mt-2 text-xs text-zinc-300">Loading benchmark history…</p> : null}

      {compareMode && extraSeries.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {symbol ? (
            <div className="rounded-lg border border-zinc-400 bg-zinc-900 px-2.5 py-1.5 text-xs" style={{ color: COMPARE_LINE_COLORS[0] }}>
              <div className="font-semibold">{symbol}</div>
              <div className="tabular-nums text-zinc-100">{formatRangeReturn(headerReturn)}</div>
            </div>
          ) : null}
          {extraSeries.map((extra, index) => {
            const peerRet =
              comparison && "returns" in comparison ? comparison.returns[extra.symbol] ?? null : null;
            const alpha = overlayAlphaPct(headerReturn, peerRet);
            return (
              <div
                key={extra.symbol}
                className="rounded-lg border bg-zinc-900 px-2.5 py-1.5 text-xs"
                style={{
                  borderColor: COMPARE_LINE_COLORS[(index + 1) % COMPARE_LINE_COLORS.length],
                  color: COMPARE_LINE_COLORS[(index + 1) % COMPARE_LINE_COLORS.length],
                }}
              >
                <div className="font-semibold">{extra.symbol}</div>
                <div className="tabular-nums text-zinc-100">{formatRangeReturn(peerRet)}</div>
                <div className={"tabular-nums " + posNegClass(alpha)}>α {formatRangeReturn(alpha)}</div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
        {RANGE_KEYS.map((key) => {
          const value = rangeReturnPct(bars, key);
          const active = key === range;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onRangeChange(key)}
              className={
                "rounded-lg border px-2 py-2 text-left " +
                (active ? "border-zinc-200 bg-zinc-800" : "border-zinc-500 bg-zinc-900 hover:bg-zinc-800")
              }
            >
              <div className="text-[11px] font-semibold text-zinc-300">{key}</div>
              <div className={"mt-0.5 text-sm font-semibold tabular-nums " + posNegClass(value)}>
                {formatRangeReturn(value)}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
