"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, Treemap, XAxis, YAxis } from "recharts";

import { TerminalTreemapWeightControls } from "@/app/components/terminal/TerminalTreemapWeightControls";
import type { PortfolioDashboard } from "@/lib/dividends/portfolioDashboard";
import {
  exposureMvByUnderlying,
  exposureTileSizeCaption,
  normalizeExposureRow,
  scopeExposureRows,
  type ExposurePieMetric,
  type ExposureRow,
  type ExposureScope,
  type SyntheticChartBasis,
} from "@/lib/analytics/exposureWeighting";
import {
  assignEarthToneColorsByLayoutOrder,
  distinctColorForIndex,
  EARTH_TONE_PIE_COLORS,
  assignColorsForAdjacentContrast,
} from "@/lib/charts/pieEarthTones";
import { formatUsd2, formatUsdCompact } from "@/lib/format";
import { formatDisplayDate, formatDisplayMonth } from "@/lib/formatDate";

function usd(v: number | null, mask: boolean) {
  if (v == null || !Number.isFinite(v)) return "—";
  return formatUsd2(v, { mask });
}

function pct(v: number | null) {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(1)}%`;
}

function yieldLineLabel(
  yieldPct: number | null | undefined,
  annualUsd: number | null | undefined,
  mask: boolean,
) {
  const pct = yieldPct != null && Number.isFinite(yieldPct) ? `${yieldPct.toFixed(1)}%` : null;
  const usd =
    annualUsd != null && Number.isFinite(annualUsd) ? formatUsdCompact(annualUsd, { mask }) : null;
  if (pct && usd) return `yield -> ${pct} = ${usd}/yr`;
  if (pct) return `yield -> ${pct}`;
  if (usd) return `yield -> ${usd}/yr`;
  return "yield -> —";
}

type DividendTreemapRow = {
  name: string;
  symbol: string;
  size: number;
  sizeLine: string;
  yieldLine: string;
  fill: string;
};

function DividendTreemapCell(props: Record<string, unknown>) {
  const { x, y, width, height, payload } = props;
  const p = (payload ?? props) as DividendTreemapRow;
  const x0 = Number(x);
  const y0 = Number(y);
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || w < 2 || !Number.isFinite(h) || h < 2) return null;

  const sym = p.symbol ?? "";
  const sizeLine = p.sizeLine ?? "—";
  const yieldLine = p.yieldLine ?? "yield -> —";
  const fill = p.fill ?? "#3f3f46";
  const clipId = `div-tm-${sym}-${Math.round(x0)}-${Math.round(y0)}`.replace(/[^a-zA-Z0-9_-]/g, "_");
  const tc = "#ffffff";
  const minDim = Math.min(w, h);
  const area = w * h;
  const fsSym = Math.round(Math.max(9, Math.min(22, minDim * 0.14 + Math.sqrt(area) * 0.016)));
  const fsSize = Math.max(8, Math.round(fsSym * 0.78));
  const fsYield = Math.max(7, Math.round(fsSym * 0.68));
  const gap1 = Math.max(2, Math.round(fsSym * 0.12));
  const gap2 = Math.max(3, Math.round(fsSym * 0.2));
  const blockH = fsSym * 1.05 + gap1 + fsSize * 1.05 + gap2 + fsYield * 1.05;
  const cx = x0 + w / 2;
  const cy = y0 + h / 2;
  const textStroke = "rgba(0,0,0,0.72)";
  const textStyle = (strokeW: number): CSSProperties => ({
    paintOrder: "stroke fill",
    stroke: textStroke,
    strokeWidth: strokeW,
  });

  if (minDim < 22 || h < 20) {
    return (
      <g>
        <title>{`${sym} · ${sizeLine} · ${yieldLine}`}</title>
        <rect x={x0} y={y0} width={w} height={h} fill={fill} stroke="#09090b" strokeWidth={1} />
      </g>
    );
  }

  if (h < blockH + 4 || w < 40) {
    const fsSmall = Math.max(8, Math.min(13, Math.round(minDim * 0.36)));
    return (
      <g>
        <title>{`${sym} · ${sizeLine} · ${yieldLine}`}</title>
        <rect x={x0} y={y0} width={w} height={h} fill={fill} stroke="#09090b" strokeWidth={1} />
        <text
          x={cx}
          y={cy + fsSmall * 0.35}
          textAnchor="middle"
          fill={tc}
          fontSize={fsSmall}
          fontWeight={800}
          style={textStyle(Math.max(1.5, fsSmall * 0.14))}
        >
          {sym}
        </text>
      </g>
    );
  }

  const ySym = cy - blockH / 2 + fsSym * 0.88;
  const ySize = ySym + gap1 + fsSize * 0.85;
  const yYield = ySize + gap2 + fsYield * 0.85;

  return (
    <g>
      <defs>
        <clipPath id={clipId}>
          <rect x={x0} y={y0} width={w} height={h} rx={1} />
        </clipPath>
      </defs>
      <title>{`${sym} · ${sizeLine} · ${yieldLine}`}</title>
      <rect x={x0} y={y0} width={w} height={h} fill={fill} stroke="#09090b" strokeWidth={1} />
      <g clipPath={`url(#${clipId})`}>
        <text
          x={cx}
          y={ySym}
          textAnchor="middle"
          fill={tc}
          fontSize={fsSym}
          fontWeight={800}
          style={textStyle(Math.max(2, fsSym * 0.14))}
        >
          {sym}
        </text>
        <text
          x={cx}
          y={ySize}
          textAnchor="middle"
          fill={tc}
          fontSize={fsSize}
          fontWeight={600}
          opacity={0.98}
          style={textStyle(Math.max(1.5, fsSize * 0.12))}
        >
          {sizeLine}
        </text>
        <text
          x={cx}
          y={yYield}
          textAnchor="middle"
          fill={tc}
          fontSize={fsYield}
          fontWeight={500}
          opacity={0.92}
          style={textStyle(Math.max(1.2, fsYield * 0.12))}
        >
          {yieldLine}
        </text>
      </g>
    </g>
  );
}

function num(v: number | null, d = 2) {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
}

type TreemapLabelMode = "dollars" | "percent";
type CumulativeDividendsRange = "1y" | "lifetime";

function readTreemapScope(): ExposureScope {
  try {
    const v = localStorage.getItem("dividends_treemap_scope_v1");
    if (v === "brokerage" || v === "retirement" || v === "net") return v;
  } catch {
    /* ignore */
  }
  return "net";
}

function readTreemapMetric(): ExposurePieMetric {
  try {
    const v = localStorage.getItem("dividends_treemap_metric_v1");
    if (v === "spot" || v === "synthetic" || v === "net") return v;
  } catch {
    /* ignore */
  }
  return "net";
}

function readTreemapSyntheticBasis(): SyntheticChartBasis {
  try {
    const v = localStorage.getItem("dividends_treemap_synthetic_basis_v1");
    if (v === "delta" || v === "mark") return v;
  } catch {
    /* ignore */
  }
  return "delta";
}

/** YYYY-MM for the first month included in a trailing-12-month window. */
function trailingTwelveMonthCutoffYm(): string {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  return `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}`;
}

function buildCumulativeDividendSeries(
  rows: Array<{ month: string; amount: number; cumulative: number }>,
  range: CumulativeDividendsRange,
): Array<{ month: string; amount: number; cumulative: number }> {
  const cutoff = range === "1y" ? trailingTwelveMonthCutoffYm() : null;
  const filtered = cutoff ? rows.filter((r) => r.month >= cutoff) : rows;
  let cum = 0;
  return filtered.map((r) => {
    cum += r.amount;
    return { month: r.month, amount: r.amount, cumulative: cum };
  });
}

type Props = {
  dashboard: PortfolioDashboard | null;
  masked: boolean;
};

export function DividendBookDashboard({ dashboard, masked }: Props) {
  const [treemapLabelMode, setTreemapLabelMode] = useState<TreemapLabelMode>("dollars");
  const [cumRange, setCumRange] = useState<CumulativeDividendsRange>("lifetime");
  const [treemapScope, setTreemapScope] = useState<ExposureScope>("net");
  const [treemapMetric, setTreemapMetric] = useState<ExposurePieMetric>("net");
  const [treemapSyntheticBasis, setTreemapSyntheticBasis] = useState<SyntheticChartBasis>("delta");
  const treemapPrefsHydratedRef = useRef(false);
  const [exposureRows, setExposureRows] = useState<ExposureRow[]>([]);
  const [exposureBuckets, setExposureBuckets] = useState<
    Array<{ bucketKey: "brokerage" | "retirement"; exposure: ExposureRow[] }>
  >([]);

  useEffect(() => {
    setTreemapScope(readTreemapScope());
    setTreemapMetric(readTreemapMetric());
    setTreemapSyntheticBasis(readTreemapSyntheticBasis());
    treemapPrefsHydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!treemapPrefsHydratedRef.current) return;
    try {
      localStorage.setItem("dividends_treemap_scope_v1", treemapScope);
      localStorage.setItem("dividends_treemap_metric_v1", treemapMetric);
      localStorage.setItem("dividends_treemap_synthetic_basis_v1", treemapSyntheticBasis);
    } catch {
      /* ignore */
    }
  }, [treemapScope, treemapMetric, treemapSyntheticBasis]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const pageResp = await fetch("/api/allocation/page-data?synthetic=1&lite=1", { cache: "no-store" });
        const pageJson = (await pageResp.json()) as {
          ok: boolean;
          exposure?: ExposureRow[];
          buckets?: Array<{ bucketKey: "brokerage" | "retirement"; exposure: ExposureRow[] }>;
        };
        if (cancelled) return;
        if (pageJson.ok) {
          setExposureRows((pageJson.exposure ?? []).map(normalizeExposureRow));
          setExposureBuckets(
            (pageJson.buckets ?? []).map((b) => ({
              ...b,
              exposure: (b.exposure ?? []).map(normalizeExposureRow),
            })),
          );
        }
      } catch {
        /* keep prior exposure data */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const spotMvBySym = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of dashboard?.treemap ?? []) {
      m.set(t.symbol.toUpperCase(), t.value);
    }
    return m;
  }, [dashboard?.treemap]);

  const treemapMvBySym = useMemo(() => {
    if (exposureRows.length === 0) return spotMvBySym;
    const scoped = scopeExposureRows(exposureRows, exposureBuckets, treemapScope);
    const weighted = exposureMvByUnderlying(scoped, treemapMetric, treemapSyntheticBasis);
    return weighted.size > 0 ? weighted : spotMvBySym;
  }, [exposureRows, exposureBuckets, treemapScope, treemapMetric, treemapSyntheticBasis, spotMvBySym]);

  const treemapSizeCaption = useMemo(
    () => exposureTileSizeCaption(treemapScope, treemapMetric, treemapSyntheticBasis),
    [treemapScope, treemapMetric, treemapSyntheticBasis],
  );

  const treemapData = useMemo(() => {
    const rows = [...(dashboard?.treemap ?? [])].sort((a, b) => {
      const mvA = treemapMvBySym.get(a.symbol.toUpperCase()) ?? a.value;
      const mvB = treemapMvBySym.get(b.symbol.toUpperCase()) ?? b.value;
      return mvB - mvA;
    });
    const totalValue = rows.reduce(
      (sum, t) => sum + (treemapMvBySym.get(t.symbol.toUpperCase()) ?? t.value),
      0,
    );
    const colorBySym = assignEarthToneColorsByLayoutOrder(rows.map((t) => t.symbol));
    return rows
      .map((t) => {
        const size = treemapMvBySym.get(t.symbol.toUpperCase()) ?? t.value;
        if (!Number.isFinite(size) || size <= 0) return null;
        const sharePct = totalValue > 0 ? (size / totalValue) * 100 : null;
        const sizeLine =
          treemapLabelMode === "dollars" ? usd(size, masked) : pct(sharePct);
        return {
          name: t.symbol,
          symbol: t.symbol,
          sizeLine,
          yieldLine: yieldLineLabel(t.yieldPct, t.annualDivUsd, masked),
          size,
          fill: colorBySym.get(t.symbol) ?? distinctColorForIndex(0),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x != null);
  }, [dashboard?.treemap, treemapMvBySym, masked, treemapLabelMode]);

  const cumData = useMemo(
    () => buildCumulativeDividendSeries(dashboard?.cumulativeDividends ?? [], cumRange),
    [dashboard?.cumulativeDividends, cumRange],
  );

  if (!dashboard || dashboard.totalPositions === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-500/60 bg-zinc-950/40 px-6 py-12 text-center text-[15px] leading-relaxed text-zinc-300">
        Add symbols to this portfolio, set share counts, and build history to populate the overview (income and cumulative
        dividends use simulated monthly payouts from your holdings).
      </div>
    );
  }

  const d = dashboard;

  return (
    <div className="grid gap-6">

      <div className="grid gap-5 rounded-xl border border-zinc-600/80 bg-zinc-950 p-5 shadow-lg sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-amber-200/95">Portfolio</div>
          <div className="mt-3 grid gap-0">
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Total positions</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{d.totalPositions}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Total shares</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{num(d.totalShares, 4)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Total value</span>
              <span className="text-sm font-semibold tabular-nums text-amber-50">{usd(d.totalValue, masked)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Largest</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{d.largest ? `${d.largest.symbol} (${pct(d.largest.pct)})` : "—"}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 py-2">
              <span className="text-sm text-zinc-400">Smallest</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{d.smallest ? `${d.smallest.symbol} (${pct(d.smallest.pct)})` : "—"}</span>
            </div>
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-cyan-200/95">Income</div>
          <div className="mt-3 grid gap-0">
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">All-time</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{usd(d.income.allTime, masked)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">YTD</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{usd(d.income.ytd, masked)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Last 30 days</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{usd(d.income.last30d, masked)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Last 7 days</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{usd(d.income.last7d, masked)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 py-2">
              <span className="text-sm text-zinc-400"># payments</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{d.income.paymentCount}</span>
            </div>
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-amber-200/95">Growth</div>
          <div className="mt-3 grid gap-0">
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">DRIP shares</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{num(d.growth.dripShares, 4)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Avg days btwn pmts</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{d.growth.avgDaysBetweenPayments != null ? num(d.growth.avgDaysBetweenPayments, 1) : "—"}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Avg wk contribution</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{usd(d.growth.avgWeeklyContribution, masked)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Annual run rate</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{usd(d.growth.annualRunRate, masked)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 py-2">
              <span className="text-sm text-zinc-400">Monthly avg</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{usd(d.growth.monthlyAvg, masked)}</span>
            </div>
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-orange-200/95">Upcoming</div>
          <div className="mt-3 grid gap-0">
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Next 30 days</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{usd(d.upcoming.next30dAmount, masked)}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Payments coming</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{d.upcoming.paymentsComing}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Next payer</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{d.upcoming.nextPayer ?? "—"}</span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 border-b border-zinc-700/80 py-2">
              <span className="text-sm text-zinc-400">Next date</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">
                {formatDisplayDate(d.upcoming.nextDate)}
              </span>
            </div>
            <div className="flex min-h-10 items-center justify-between gap-4 py-2">
              <span className="text-sm text-zinc-400">Milestones hit</span>
              <span className="text-sm font-medium tabular-nums text-zinc-100">{d.milestonesHit}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-600/80 bg-zinc-950 p-5 shadow-lg sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold uppercase tracking-wide text-cyan-200/95">Cumulative dividends</div>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                Running total of simulated monthly payouts (Yahoo dividend history × your share counts).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-500">Range</span>
              <button
                type="button"
                onClick={() => setCumRange("1y")}
                className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                  cumRange === "1y"
                    ? "bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50"
                    : "border border-zinc-600 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                1 year
              </button>
              <button
                type="button"
                onClick={() => setCumRange("lifetime")}
                className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                  cumRange === "lifetime"
                    ? "bg-cyan-500/25 text-cyan-100 ring-1 ring-cyan-400/50"
                    : "border border-zinc-600 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Lifetime
              </button>
            </div>
          </div>
          <div className="mt-5 h-56 w-full min-w-0">
            {cumData.length === 0 ? (
              <div className="flex h-full items-center justify-center px-4 text-center text-sm leading-relaxed text-zinc-400">
                No dividend cashflows matched these tickers yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200} initialDimension={{ width: 480, height: 224 }}>
                <LineChart data={cumData} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
                  <XAxis
                    dataKey="month"
                    tick={{ fill: "#a1a1aa", fontSize: 11 }}
                    tickFormatter={(v: string) => formatDisplayMonth(v, v)}
                  />
                  <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} tickFormatter={(v: number) => usd(v, masked)} width={60} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      const row = payload[0]?.payload as { amount?: number; cumulative?: number } | undefined;
                      return (
                        <div className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs shadow-md dark:border-white/20 dark:bg-zinc-900">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {typeof label === "string" ? formatDisplayMonth(label, label) : String(label)}
                          </div>
                          <div className="mt-1 space-y-0.5 tabular-nums text-zinc-700 dark:text-zinc-300">
                            <div>This month: {usd(row?.amount ?? null, masked)}</div>
                            <div>Cumulative: {usd(row?.cumulative ?? null, masked)}</div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="cumulative"
                    name="Cumulative dividends"
                    stroke={EARTH_TONE_PIE_COLORS[0]}
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-600/80 bg-zinc-950 p-5 shadow-lg sm:p-6">
          <div className="text-sm font-semibold uppercase tracking-wide text-fuchsia-200/95">Sector value</div>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">Weights from local taxonomy + live marks.</p>
          <div className="mt-5 h-56 w-full min-w-0">
            {d.sectorBreakdown.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-zinc-400">No sector data.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200} initialDimension={{ width: 480, height: 224 }}>
                <PieChart>
                  <Pie
                    data={d.sectorBreakdown}
                    dataKey="value"
                    nameKey="sector"
                    cx="50%"
                    cy="50%"
                    outerRadius={78}
                    stroke="#18181b"
                  >
                    {assignColorsForAdjacentContrast(d.sectorBreakdown.length).map((fill, i) => (
                      <Cell key={i} fill={fill} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => usd(typeof v === "number" ? v : Number(v), masked)} />
                  <Legend wrapperStyle={{ fontSize: 12, lineHeight: "1.35rem" }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="mt-3 text-center text-sm text-zinc-400">
            Diversification score:{" "}
            <span className="font-semibold text-zinc-100">
              {d.diversificationScore != null ? `${d.diversificationScore}/100` : "—"}
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-600/80 bg-zinc-950 p-5 shadow-lg sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold uppercase tracking-wide text-emerald-200/95">Ticker treemap — position size</div>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">{treemapSizeCaption}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">Labels</span>
            <button
              type="button"
              onClick={() => setTreemapLabelMode("dollars")}
              className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                treemapLabelMode === "dollars"
                  ? "bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/50"
                  : "border border-zinc-600 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Dollars
            </button>
            <button
              type="button"
              onClick={() => setTreemapLabelMode("percent")}
              className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                treemapLabelMode === "percent"
                  ? "bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/50"
                  : "border border-zinc-600 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              % of total
            </button>
          </div>
        </div>
        <TerminalTreemapWeightControls
          panel="dark"
          scope={treemapScope}
          onScopeChange={setTreemapScope}
          pieMetric={treemapMetric}
          onPieMetricChange={setTreemapMetric}
          syntheticChartBasis={treemapSyntheticBasis}
          onSyntheticChartBasisChange={setTreemapSyntheticBasis}
        />
        <div className="mt-5 h-72 w-full min-w-0">
          {treemapData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-zinc-400">No market values to chart.</div>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={260} initialDimension={{ width: 640, height: 288 }}>
              <Treemap
                data={treemapData}
                dataKey="size"
                nameKey="name"
                aspectRatio={4 / 3}
                stroke="#09090b"
                isAnimationActive={false}
                content={<DividendTreemapCell />}
              />
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}
