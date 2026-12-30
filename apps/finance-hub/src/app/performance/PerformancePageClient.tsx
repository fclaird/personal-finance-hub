"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { EditablePageHeading } from "@/app/components/EditableHeading";
import { usePrivacy } from "@/app/components/PrivacyProvider";
import { InternalPerformancePanel, type InternalChartRow, type InternalSymbol } from "@/app/performance/InternalPerformancePanel";
import { PerformanceHeroChart, type HeroChartRow, type OverlaySeries } from "@/app/performance/PerformanceHeroChart";
import { PerformanceRightRail, type ScoreboardRow } from "@/app/performance/PerformanceRightRail";
import {
  PERF_CARD,
  PERF_INPUT,
  PERF_LABEL,
  PERF_PILL,
  PERF_PILL_ACTIVE,
  PERF_TAB,
  PERF_TAB_ACTIVE,
} from "@/app/performance/performanceUi";
import { formatRangeReturn } from "@/lib/companyOverview/format";
import { formatSignedUsd2, formatUsd2 } from "@/lib/format";
import { formatDisplayDate } from "@/lib/formatDate";
import {
  CUSTOM_BENCHMARK_COLORS,
  MAX_CUSTOM_BENCHMARKS,
  PERFORMANCE_BENCHMARKS,
  PORTFOLIO_LINE_COLOR,
  SYNTHETIC_BENCHMARKS,
  customBenchmarkId,
  parseCustomBenchmarkSymbol,
  type OverlayBenchmarkId,
} from "@/lib/market/performanceBenchmarks";
import { alphaSpreadPct, blend6040Pct } from "@/lib/performance/benchmarkSpread";
import {
  plotValueForScale,
  seriesHasNonPositive,
  transformDisplayValue,
  yAxisDomain,
  type DisplayMode,
  type YFitMode,
  type YScaleMode,
} from "@/lib/performance/chartScale";
import { computePeriodSummaryStats, drawdownSeries } from "@/lib/performance/periodStats";
import {
  allRangeReturns,
  rebaseWindowSeries,
  sliceSeriesForRange,
  windowDollarChange,
  windowReturnPct,
  type PerformanceRangeKey,
  type PerformanceSeriesPoint,
} from "@/lib/performance/timeframeReturns";
import { posNegClass } from "@/lib/terminal/colors";

const BENCHMARK_PREF_KEY = "fh.performance.benchmarks.v2";
const CUSTOM_PREF_KEY = "fh.performance.customBenchmarks.v1";
const INTERNAL_METHOD_KEY = "fh.performance.internalMethod.v1";

const INTERNAL_METHODS = [
  {
    id: "capital",
    label: "Capital",
    hint: "Profit divided by the money at risk: shares at the starting price, short-put collateral, long-call premium, and later buys.",
  },
  {
    id: "twr",
    label: "Time-weighted",
    hint: "Daily returns chained on capital at risk, with opens, closes, rolls, and collateral removed so new cash does not count as a gain.",
  },
  {
    id: "dietz",
    label: "Modified Dietz",
    hint: "One return for the whole window on capital at risk, giving more weight to cash that has been invested for longer.",
  },
  {
    id: "exposure",
    label: "Exposure",
    hint: "Profit divided by average daily share exposure at the starting stock price, using a stored option delta. Blank when the stock has no mark.",
  },
] as const;

type InternalMethod = (typeof INTERNAL_METHODS)[number]["id"];
type PerformanceTab = "overview" | "benchmarks" | "risk" | "attribution";
type Bucket = "combined" | "retirement" | "brokerage";

const TABS: Array<{ id: PerformanceTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "benchmarks", label: "Benchmarks" },
  { id: "risk", label: "Drawdown & Risk" },
  { id: "attribution", label: "Attribution" },
];

type HistoryChartRow = {
  date: string;
  seq_index: number;
  portfolio: number;
  spy: number | null;
  qqq: number | null;
  iwm?: number | null;
  dia?: number | null;
  vt?: number | null;
  agg?: number | null;
  wti?: number | null;
  btc?: number | null;
  eth?: number | null;
  custom?: Record<string, number | null>;
  raw_portfolio_value?: number;
};

type HistoryPayload = {
  ok: boolean;
  chart_data?: HistoryChartRow[];
  cash_flows?: Array<{ date: string; amount: number }>;
  cash_flow_history_present?: boolean;
  meta?: {
    tracking_start?: string | null;
    tracking_reset_forward?: boolean;
  };
  total_return_pct?: number | null;
  vs_spy?: number | null;
  vs_qqq?: number | null;
  error?: string;
};

type InternalPayload = {
  ok: boolean;
  symbols?: InternalSymbol[];
  chart_data?: InternalChartRow[];
  error?: string;
};

function parseInternalMethod(value: string | null): InternalMethod | null {
  return INTERNAL_METHODS.some((method) => method.id === value) ? (value as InternalMethod) : null;
}

function readInternalMethod(): InternalMethod {
  if (typeof window === "undefined") return "capital";
  const fromUrl = parseInternalMethod(new URLSearchParams(window.location.search).get("method"));
  if (fromUrl) return fromUrl;
  try {
    return parseInternalMethod(window.localStorage.getItem(INTERNAL_METHOD_KEY)) ?? "capital";
  } catch {
    return "capital";
  }
}

const methodListeners = new Set<() => void>();

function subscribeInternalMethod(listener: () => void) {
  methodListeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    methodListeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

function publishInternalMethod(method: InternalMethod) {
  try {
    window.localStorage.setItem(INTERNAL_METHOD_KEY, method);
  } catch {
    /* ignore private mode */
  }
  const url = new URL(window.location.href);
  url.searchParams.set("method", method);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  for (const listener of methodListeners) listener();
}

function storedIds(): OverlayBenchmarkId[] | null {
  try {
    const raw = window.localStorage.getItem(BENCHMARK_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((id): id is OverlayBenchmarkId => typeof id === "string" && id.length > 0);
  } catch {
    return null;
  }
}

function storedCustom(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PREF_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === "string" ? parseCustomBenchmarkSymbol(item) : null))
      .filter((item): item is string => item != null)
      .slice(0, MAX_CUSTOM_BENCHMARKS);
  } catch {
    return [];
  }
}

async function safeJson(resp: Response) {
  const text = await resp.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    const url = resp.url || "(unknown url)";
    throw new Error(`Non-JSON response (${resp.status}) from ${url}: ${text ? text.slice(0, 200) : "(empty body)"}`);
  }
}

function trackingStartMs(iso: string | null | undefined): number {
  if (!iso) return Date.now();
  const [y, m, day] = iso.split("-").map(Number);
  if (!y || !m || !day) return Date.now();
  return new Date(y, m - 1, day).getTime();
}

function formatTrackingElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) return `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function TrackingDurationClock({ startIso }: { startIso: string | null | undefined }) {
  const [elapsed, setElapsed] = useState<string | null>(null);
  useEffect(() => {
    const startMs = trackingStartMs(startIso);
    const tick = () => setElapsed(formatTrackingElapsed(Date.now() - startMs));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [startIso]);
  return (
    <div className="shrink-0 text-right" aria-live="polite">
      <div className={PERF_LABEL}>Tracked</div>
      <div className="mt-0.5 min-w-[7.5rem] font-mono text-lg font-semibold tabular-nums text-zinc-50">
        {elapsed ?? "00:00:00"}
      </div>
    </div>
  );
}

function seriesFromHistory(rows: HistoryChartRow[], customSymbols: string[]): PerformanceSeriesPoint[] {
  return rows.map((row) => {
    const benchmarks: Record<string, number | null> = {
      spy: row.spy,
      qqq: row.qqq,
      iwm: row.iwm ?? null,
      dia: row.dia ?? null,
      vt: row.vt ?? null,
      agg: row.agg ?? null,
      wti: row.wti ?? null,
      btc: row.btc ?? null,
      eth: row.eth ?? null,
      bal6040: blend6040Pct(row.spy, row.agg ?? null),
    };
    for (const symbol of customSymbols) {
      benchmarks[customBenchmarkId(symbol)] = row.custom?.[symbol] ?? null;
    }
    return {
      date: row.date,
      portfolioPct: row.portfolio,
      rawValue: row.raw_portfolio_value ?? null,
      benchmarks,
    };
  });
}

export function PerformancePageClient() {
  const privacy = usePrivacy();
  const [bucket, setBucket] = useState<Bucket>("combined");
  const [tab, setTab] = useState<PerformanceTab>("overview");
  const [range, setRange] = useState<PerformanceRangeKey>("All");
  const [hist, setHist] = useState<HistoryPayload | null>(null);
  const [fallbackValue, setFallbackValue] = useState<number | null>(null);
  const [internal, setInternal] = useState<InternalPayload | null>(null);
  const [internalLoading, setInternalLoading] = useState(false);
  const [histLoading, setHistLoading] = useState(false);
  const [enabledIds, setEnabledIds] = useState<OverlayBenchmarkId[]>(["spy", "qqq"]);
  const [customSymbols, setCustomSymbols] = useState<string[]>([]);
  const [customDraft, setCustomDraft] = useState("");
  const [prefsReady, setPrefsReady] = useState(false);
  const [displayMode, setDisplayMode] = useState<DisplayMode>("pct");
  const [scaleMode, setScaleMode] = useState<YScaleMode>("linear");
  const [fitMode, setFitMode] = useState<YFitMode>("auto");
  const [showMarkers, setShowMarkers] = useState(true);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const method = useSyncExternalStore(subscribeInternalMethod, readInternalMethod, () => "capital" as InternalMethod);
  const methodLabel = INTERNAL_METHODS.find((item) => item.id === method)?.label ?? "Capital";

  useEffect(() => {
    const stored = storedIds();
    if (stored) setEnabledIds(stored);
    setCustomSymbols(storedCustom());
    setPrefsReady(true);
  }, []);

  useEffect(() => {
    if (!prefsReady) return;
    window.localStorage.setItem(BENCHMARK_PREF_KEY, JSON.stringify(enabledIds));
    window.localStorage.setItem(CUSTOM_PREF_KEY, JSON.stringify(customSymbols));
  }, [customSymbols, enabledIds, prefsReady]);

  useEffect(() => {
    try {
      window.localStorage.setItem(INTERNAL_METHOD_KEY, method);
    } catch {
      /* ignore private mode */
    }
    if (tab !== "attribution") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("method") === method) return;
    url.searchParams.set("method", method);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [method, tab]);

  useEffect(() => {
    let cancelled = false;
    setHistLoading(true);
    void (async () => {
      try {
        const custom = customSymbols.length > 0 ? `&custom=${encodeURIComponent(customSymbols.join(","))}` : "";
        const url = `/api/performance/history?timeframe=ALL&bucket=${encodeURIComponent(bucket)}${custom}`;
        const resp = await fetch(url, { cache: "no-store" });
        const json = (await safeJson(resp)) as HistoryPayload;
        if (!cancelled) {
          if (json.ok) setHist(json);
          else setHist({ ok: false, error: json.error ?? "Failed to load history" });
        }
      } catch (e) {
        if (!cancelled) setHist({ ok: false, error: e instanceof Error ? e.message : String(e) });
      } finally {
        if (!cancelled) setHistLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bucket, customSymbols]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const resp = await fetch("/api/performance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bucket }),
        });
        const json = (await safeJson(resp)) as { series?: Array<{ totalMarketValue?: number }> };
        const last = json.series?.[json.series.length - 1]?.totalMarketValue;
        if (!cancelled) setFallbackValue(typeof last === "number" && Number.isFinite(last) ? last : null);
      } catch {
        if (!cancelled) setFallbackValue(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bucket]);

  useEffect(() => {
    if (tab !== "attribution") return;
    let cancelled = false;
    setInternalLoading(true);
    void (async () => {
      try {
        const url = `/api/performance/internal?bucket=${encodeURIComponent(bucket)}&method=${encodeURIComponent(method)}`;
        const resp = await fetch(url, { cache: "no-store" });
        const json = (await safeJson(resp)) as InternalPayload;
        if (!cancelled) {
          if (json.ok) setInternal(json);
          else setInternal({ ok: false, error: json.error ?? "Failed to load internal performance" });
        }
      } catch (e) {
        if (!cancelled) setInternal({ ok: false, error: e instanceof Error ? e.message : String(e) });
      } finally {
        if (!cancelled) setInternalLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bucket, method, tab]);

  const series = useMemo(
    () => seriesFromHistory(hist?.chart_data ?? [], customSymbols),
    [customSymbols, hist],
  );
  const rangeReturns = useMemo(() => allRangeReturns(series), [series]);
  const windowSlice = useMemo(() => sliceSeriesForRange(series, range), [range, series]);
  const rebased = useMemo(() => rebaseWindowSeries(windowSlice), [windowSlice]);
  const periodReturn = windowReturnPct(windowSlice);
  const periodDollars = windowDollarChange(windowSlice);
  const totalReturn = rangeReturns.All;
  const lastValue = (series.length > 0 ? series[series.length - 1]!.rawValue : null) ?? fallbackValue;
  const firstValue = series.length > 0 ? series[0]!.rawValue : null;
  const totalDollars =
    lastValue != null && firstValue != null && Number.isFinite(lastValue) && Number.isFinite(firstValue)
      ? lastValue - firstValue
      : null;

  const overlayCatalog = useMemo(() => {
    const builtIn: OverlaySeries[] = PERFORMANCE_BENCHMARKS.map((b) => ({
      id: b.id,
      label: b.label,
      color: b.color,
      dash: b.dash,
    }));
    const synthetic: OverlaySeries[] = SYNTHETIC_BENCHMARKS.map((b) => ({
      id: b.id,
      label: b.label,
      color: b.color,
      dash: b.dash,
    }));
    const custom: OverlaySeries[] = customSymbols.map((symbol, i) => ({
      id: customBenchmarkId(symbol),
      label: symbol,
      color: CUSTOM_BENCHMARK_COLORS[i % CUSTOM_BENCHMARK_COLORS.length]!,
      dash: "4 2",
    }));
    return [...builtIn, ...synthetic, ...custom];
  }, [customSymbols]);

  const enabled = useMemo(() => new Set(enabledIds), [enabledIds]);
  const activeOverlays = overlayCatalog.filter((item) => enabled.has(item.id as OverlayBenchmarkId));
  const dualAxis = displayMode === "value" && activeOverlays.length > 0;
  const windowStartValue = rebased[0]?.rawValue ?? null;

  const plotRows = useMemo((): HeroChartRow[] => {
    return rebased.map((point, idx) => {
      const portfolioDisplay = transformDisplayValue(point.portfolioPct, point.rawValue, displayMode);
      const overlays: Record<string, number | null> = {};
      const overlayDisplay: Record<string, number | null> = {};
      for (const overlay of overlayCatalog) {
        const pct = point.benchmarks[overlay.id] ?? null;
        overlayDisplay[overlay.id] = pct;
        if (dualAxis) overlays[overlay.id] = pct;
        else overlays[overlay.id] = plotValueForScale(transformDisplayValue(pct, null, displayMode === "value" ? "pct" : displayMode), displayMode === "value" ? "pct" : displayMode, scaleMode);
      }
      return {
        asOf: point.date,
        asOfLabel: formatDisplayDate(point.date, { fallback: point.date }),
        seqIndex: idx,
        portfolioPlot: plotValueForScale(portfolioDisplay, displayMode, scaleMode),
        portfolioDisplay: point.portfolioPct,
        portfolioRaw: point.rawValue,
        overlays,
        overlayDisplay,
      };
    });
  }, [displayMode, dualAxis, overlayCatalog, rebased, scaleMode]);

  const plottedValues = plotRows.flatMap((row) => [
    transformDisplayValue(
      displayMode === "pct" ? row.portfolioDisplay : row.portfolioDisplay,
      row.portfolioRaw,
      displayMode,
    ),
    ...(dualAxis
      ? []
      : activeOverlays.map((overlay) =>
          transformDisplayValue(row.overlayDisplay[overlay.id], null, displayMode === "value" ? "pct" : displayMode),
        )),
  ]);
  const logBlocked = scaleMode === "log" && seriesHasNonPositive(plottedValues, displayMode, "log");
  const yDomain = yAxisDomain(
    [
      ...plotRows.map((row) => transformDisplayValue(row.portfolioDisplay, row.portfolioRaw, displayMode)),
      ...(dualAxis
        ? []
        : plotRows.flatMap((row) =>
            activeOverlays.map((overlay) =>
              transformDisplayValue(
                row.overlayDisplay[overlay.id],
                null,
                displayMode === "value" ? "pct" : displayMode,
              ),
            ),
          )),
    ],
    fitMode,
    displayMode,
    logBlocked ? "linear" : scaleMode,
    windowStartValue,
  );

  const lastRebased = rebased.length > 0 ? rebased[rebased.length - 1]! : null;
  const scoreboard: ScoreboardRow[] = overlayCatalog.map((overlay) => {
    const ret = lastRebased?.benchmarks[overlay.id] ?? null;
    return {
      id: overlay.id,
      label: overlay.label,
      color: overlay.color,
      enabled: enabled.has(overlay.id as OverlayBenchmarkId),
      returnPct: ret,
      alphaPct: alphaSpreadPct(periodReturn, ret),
    };
  });
  const primaryBenchmarkId = enabled.has("spy") ? "spy" : (activeOverlays[0]?.id ?? "spy");
  const primaryBenchmarkLabel = overlayCatalog.find((item) => item.id === primaryBenchmarkId)?.label ?? "SPY";
  const stats = useMemo(
    () =>
      computePeriodSummaryStats(
        rebased,
        primaryBenchmarkId,
        hist?.cash_flows ?? [],
        hist?.cash_flow_history_present === true,
      ),
    [hist?.cash_flow_history_present, hist?.cash_flows, primaryBenchmarkId, rebased],
  );
  const dd = useMemo(() => drawdownSeries(rebased), [rebased]);

  const trackingStart = hist?.ok ? hist.meta?.tracking_start : null;
  const trackingResetForward = hist?.ok ? hist.meta?.tracking_reset_forward === true : false;
  const trackingStartLabel = trackingStart ? formatDisplayDate(trackingStart) : "today";
  const missingBenchmarks = overlayCatalog.filter(
    (overlay) => enabled.has(overlay.id as OverlayBenchmarkId) && rebased.length > 0 && rebased.every((row) => row.benchmarks[overlay.id] == null),
  );

  function toggleBenchmark(id: string) {
    const overlayId = id as OverlayBenchmarkId;
    setEnabledIds((prev) => (prev.includes(overlayId) ? prev.filter((item) => item !== overlayId) : [...prev, overlayId]));
  }

  function addCustomSymbol() {
    const symbol = parseCustomBenchmarkSymbol(customDraft);
    if (!symbol) return;
    setCustomSymbols((prev) => (prev.includes(symbol) || prev.length >= MAX_CUSTOM_BENCHMARKS ? prev : [...prev, symbol]));
    setEnabledIds((prev) => {
      const id = customBenchmarkId(symbol);
      return prev.includes(id) ? prev : [...prev, id];
    });
    setCustomDraft("");
  }

  const emptyMessage =
    histLoading
      ? null
      : series.length < 2
        ? "Not enough aligned data yet. Connect Schwab and run syncs — the chart fills from the first trading day with Schwab liquidation totals."
        : windowSlice.length < 2
          ? "Tracked history does not cover this window."
          : null;

  return (
    <div className="flex w-full flex-col bg-[#0a0a0a] text-zinc-100 lg:min-h-0 lg:flex-1 lg:flex-row">
      <div className="min-w-0 flex-1 px-4 py-4 sm:px-6 lg:overflow-y-auto">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
              <EditablePageHeading pageId="performance" defaultTitle="Performance" />
            </h1>
            <div className="mt-3 flex flex-wrap items-end gap-6">
              <div>
                <div className={PERF_LABEL}>Portfolio value</div>
                <div className="text-4xl font-semibold tabular-nums text-zinc-50">
                  {lastValue == null ? "—" : formatUsd2(lastValue, { mask: privacy.masked })}
                </div>
              </div>
              <div>
                <div className={PERF_LABEL}>Total return</div>
                <div className={"text-lg font-semibold tabular-nums " + posNegClass(totalReturn)}>
                  {totalDollars == null ? "—" : formatSignedUsd2(totalDollars, { mask: privacy.masked })}{" "}
                  {formatRangeReturn(totalReturn)}
                </div>
              </div>
              <div>
                <div className={PERF_LABEL}>Value change · {range}</div>
                <div className={"text-lg font-semibold tabular-nums " + posNegClass(periodReturn)}>
                  {periodDollars == null ? "—" : formatSignedUsd2(periodDollars, { mask: privacy.masked })}{" "}
                  {formatRangeReturn(periodReturn)}
                </div>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <TrackingDurationClock startIso={trackingStart} />
            <Link href="/connections" className={PERF_PILL}>
              Connections
            </Link>
            <Link href="/allocation" className={PERF_PILL}>
              Allocation
            </Link>
          </div>
        </div>

        <p className="mt-3 text-sm leading-6 text-zinc-300">
          {trackingResetForward ? (
            <>
              Performance tracking reset on <span className="font-semibold text-zinc-50">{trackingStartLabel}</span> using
              Schwab liquidation data.
            </>
          ) : (
            <>
              Tracking began on <span className="font-semibold text-zinc-50">{trackingStartLabel}</span> using Schwab
              liquidation plus external holdings, the same source as the terminal portfolio tile.
            </>
          )}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className={PERF_LABEL}>Scope</span>
          {(["combined", "retirement", "brokerage"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setBucket(item)}
              className={bucket === item ? PERF_PILL_ACTIVE : PERF_PILL}
            >
              {item === "combined" ? "Combined" : item === "retirement" ? "Retirement" : "Brokerage"}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-1 border-b border-zinc-600 pb-2">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={tab === item.id ? PERF_TAB_ACTIVE : PERF_TAB}
            >
              {item.label}
            </button>
          ))}
        </div>

        {hist && !hist.ok && hist.error ? <p className="mt-3 text-sm text-amber-200">{hist.error}</p> : null}

        {tab !== "attribution" ? (
          <div className="mt-4">
            <PerformanceHeroChart
              rows={plotRows}
              overlays={activeOverlays}
              range={range}
              rangeReturns={rangeReturns}
              onRangeChange={setRange}
              displayMode={displayMode}
              scaleMode={scaleMode}
              fitMode={fitMode}
              onDisplayMode={setDisplayMode}
              onScaleMode={setScaleMode}
              onFitMode={setFitMode}
              showMarkers={showMarkers}
              onShowMarkers={setShowMarkers}
              logBlocked={logBlocked}
              dualAxis={dualAxis}
              privacyMasked={privacy.masked}
              loading={histLoading}
              emptyMessage={emptyMessage}
              yDomain={yDomain}
            />
          </div>
        ) : null}

        {tab === "overview" || tab === "benchmarks" ? (
          <div className={"mt-4 " + PERF_CARD}>
            <div className="text-sm font-semibold text-zinc-50">Benchmarks</div>
            <p className="mt-1 text-sm text-zinc-300">
              Toggle overlays on the chart. 60/40 is a buy-and-hold blend of SPY and AGG for the selected window.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 px-1 text-sm" style={{ color: PORTFOLIO_LINE_COLOR }}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: PORTFOLIO_LINE_COLOR }} />
                Portfolio
              </div>
              {overlayCatalog.map((overlay) => {
                const on = enabled.has(overlay.id as OverlayBenchmarkId);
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
            </div>
            <form
              className="mt-3 flex flex-wrap items-center gap-2"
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
                className={PERF_INPUT + " max-w-[12rem]"}
                style={{ colorScheme: "dark" }}
              />
              <button type="submit" className={PERF_PILL}>
                Add ticker
              </button>
              {customSymbols.map((symbol) => (
                <button
                  key={symbol}
                  type="button"
                  className={PERF_PILL}
                  onClick={() => {
                    setCustomSymbols((prev) => prev.filter((item) => item !== symbol));
                    setEnabledIds((prev) => prev.filter((id) => id !== customBenchmarkId(symbol)));
                  }}
                >
                  Remove {symbol}
                </button>
              ))}
            </form>
            {missingBenchmarks.length > 0 ? (
              <p className="mt-2 text-xs text-amber-200">
                No daily prices cached yet for {missingBenchmarks.map((item) => item.label).join(", ")}.
              </p>
            ) : null}
          </div>
        ) : null}

        {tab === "benchmarks" ? (
          <div className={"mt-4 " + PERF_CARD}>
            <div className="text-sm font-semibold text-zinc-50">Window comparison · {range}</div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-sm">
                <thead className="text-xs text-zinc-300">
                  <tr>
                    <th className="py-1 font-medium">Series</th>
                    <th className="py-1 font-medium">Return</th>
                    <th className="py-1 font-medium">Alpha vs portfolio</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-zinc-800">
                    <td className="py-1.5" style={{ color: PORTFOLIO_LINE_COLOR }}>
                      Portfolio
                    </td>
                    <td className={"py-1.5 tabular-nums " + posNegClass(periodReturn)}>{formatRangeReturn(periodReturn)}</td>
                    <td className="py-1.5 tabular-nums text-zinc-300">—</td>
                  </tr>
                  {scoreboard.map((row) => (
                    <tr key={row.id} className="border-t border-zinc-800">
                      <td className="py-1.5" style={{ color: row.color }}>
                        {row.label}
                      </td>
                      <td className={"py-1.5 tabular-nums " + posNegClass(row.returnPct)}>{formatRangeReturn(row.returnPct)}</td>
                      <td className={"py-1.5 tabular-nums " + posNegClass(row.alphaPct)}>{formatRangeReturn(row.alphaPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {tab === "risk" ? (
          <div className="mt-4 grid gap-4">
            <div className={PERF_CARD}>
              <div className="text-sm font-semibold text-zinc-50">Drawdown · {range}</div>
              {dd.length < 2 ? (
                <p className="mt-3 text-sm text-zinc-300">Not enough history to draw a drawdown path for this window.</p>
              ) : (
                <div className="mt-3 h-56 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={224} initialDimension={{ width: 640, height: 224 }}>
                    <AreaChart data={dd}>
                      <CartesianGrid stroke="rgba(212,212,216,0.18)" strokeDasharray="3 3" />
                      <XAxis dataKey="date" tick={{ fill: "#e4e4e7", fontSize: 11 }} minTickGap={28} />
                      <YAxis tick={{ fill: "#e4e4e7", fontSize: 11 }} tickFormatter={(v) => `${Number(v).toFixed(1)}%`} width={52} />
                      <Tooltip
                        contentStyle={{ background: "#09090b", border: "1px solid #a1a1aa", color: "#f4f4f5" }}
                        formatter={(value) => [formatRangeReturn(Number(value)), "Drawdown"]}
                      />
                      <Area type="monotone" dataKey="drawdownPct" stroke="#fb7185" strokeWidth={2.5} fill="rgba(244,63,94,0.28)" dot={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
            <div className={PERF_CARD}>
              <div className="text-sm font-semibold text-zinc-50">Risk stats</div>
              <dl className="mt-2 grid gap-x-8 md:grid-cols-2">
                <div className="flex justify-between border-b border-zinc-800 py-1.5 text-sm">
                  <dt className={PERF_LABEL}>Max drawdown</dt>
                  <dd className={"tabular-nums " + posNegClass(stats.maxDrawdownPct)}>{formatRangeReturn(stats.maxDrawdownPct)}</dd>
                </div>
                <div className="flex justify-between border-b border-zinc-800 py-1.5 text-sm">
                  <dt className={PERF_LABEL}>Volatility</dt>
                  <dd className="tabular-nums text-zinc-50">{stats.volatilityPct == null ? "—" : `${stats.volatilityPct.toFixed(2)}%`}</dd>
                </div>
                <div className="flex justify-between border-b border-zinc-800 py-1.5 text-sm">
                  <dt className={PERF_LABEL}>Sharpe</dt>
                  <dd className="tabular-nums text-zinc-50">{stats.sharpe == null ? "—" : stats.sharpe.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between border-b border-zinc-800 py-1.5 text-sm">
                  <dt className={PERF_LABEL}>Sortino</dt>
                  <dd className="tabular-nums text-zinc-50">{stats.sortino == null ? "—" : stats.sortino.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between border-b border-zinc-800 py-1.5 text-sm">
                  <dt className={PERF_LABEL}>Beta vs {primaryBenchmarkLabel}</dt>
                  <dd className="tabular-nums text-zinc-50">{stats.beta == null ? "—" : stats.beta.toFixed(2)}</dd>
                </div>
                <div className="flex justify-between border-b border-zinc-800 py-1.5 text-sm">
                  <dt className={PERF_LABEL}>Win rate</dt>
                  <dd className="tabular-nums text-zinc-50">{stats.winRatePct == null ? "—" : `${stats.winRatePct.toFixed(1)}%`}</dd>
                </div>
              </dl>
            </div>
          </div>
        ) : null}

        {tab === "attribution" ? (
          <div className="mt-4 grid gap-4">
            <div className={PERF_CARD}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={PERF_LABEL}>Return method</span>
                {INTERNAL_METHODS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    title={item.hint}
                    aria-pressed={method === item.id}
                    onClick={() => publishInternalMethod(item.id)}
                    className={method === item.id ? PERF_PILL_ACTIVE : PERF_PILL}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="mt-3 text-sm leading-6 text-zinc-300">
                Internal performance keeps the existing capital, time-weighted, modified Dietz, and exposure methods.
                Only positions open on the latest holdings snapshot are included.
              </p>
            </div>
            <div className={PERF_CARD}>
              <InternalPerformancePanel
                loading={internalLoading}
                error={internal && !internal.ok ? (internal.error ?? "Failed to load internal performance") : null}
                symbols={internal?.symbols ?? []}
                rows={internal?.chart_data ?? []}
                methodLabel={methodLabel}
              />
            </div>
          </div>
        ) : null}
      </div>
      <PerformanceRightRail
        collapsed={railCollapsed}
        onToggle={() => setRailCollapsed((v) => !v)}
        rows={scoreboard}
        onToggleBenchmark={toggleBenchmark}
        stats={stats}
        privacyMasked={privacy.masked}
        primaryBenchmarkLabel={primaryBenchmarkLabel}
        cashFlowHistoryPresent={hist?.cash_flow_history_present === true}
        valueChangePct={periodReturn}
      />
    </div>
  );
}
