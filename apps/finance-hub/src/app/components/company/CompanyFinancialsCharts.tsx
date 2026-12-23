"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { COMPANY_CARD, COMPANY_LABEL } from "@/app/components/company/companyUi";
import type { EpsPoint } from "@/lib/companyOverview/epsSeries";
import {
  consensusNetMarginPct,
  IMPLIED_FCF_FORMULA,
  IMPLIED_FCF_LABEL,
  snapshotHasConsensus,
  yahooPeriod,
  type ForwardConsensusSnapshot,
  type ImpliedFcfPoint,
} from "@/lib/companyOverview/forwardConsensusParse";
import { buildProfitWaterfall } from "@/lib/companyOverview/financialsWaterfall";
import { formatMaybeNumber, formatMaybePct, formatMaybeUsdCompact } from "@/lib/companyOverview/format";
import type { FinancialPeriod } from "@/lib/companyOverview/secXbrlFinancials";
import { companyPageHref } from "@/lib/companyOverview/symbolRail";

type PeriodMode = "annual" | "quarterly";

type FinancialsResponse = {
  ok?: boolean;
  error?: string;
  annual?: FinancialPeriod[];
  quarterly?: FinancialPeriod[];
  epsAnnual?: EpsPoint[];
  epsQuarterly?: EpsPoint[];
  stale?: boolean;
  forward?: (ForwardConsensusSnapshot & { stale?: boolean }) | null;
  impliedFcf?: ImpliedFcfPoint[];
  trailingFcfMargin?: number | null;
};

type PerfRow = {
  label: string;
  periodEnd: string;
  revenue: number | null;
  netIncome: number | null;
  netMarginPct: number | null;
  forward: boolean;
};

type CashRow = {
  label: string;
  periodEnd: string;
  totalDebt: number | null;
  cash: number | null;
  freeCashFlow: number | null;
  impliedFcf: number | null;
  forward: boolean;
};

const AXIS = { fill: "#e4e4e7", fontSize: 11 };
const GRID = "rgba(212,212,216,0.22)";
const REVENUE = "#22d3ee";
const INCOME = "#4ade80";
const MARGIN = "#fbbf24";
const DEBT = "#e879f9";
const CASH = "#22d3ee";
const FCF = "#4ade80";
const ACTUAL = "#4ade80";
const ESTIMATE = "#e4e4e7";
const WATERFALL_TOTAL = "#22d3ee";
const WATERFALL_DOWN = "#fb7185";
const WATERFALL_UP = "#4ade80";
const IMPLIED_FCF = "#fbbf24";

function ChartTooltip({
  active,
  payload,
  label,
  valueKind,
}: {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number | string | null;
    color?: string;
    dataKey?: string;
    payload?: {
      estimateLow?: number | null;
      estimateHigh?: number | null;
      numAnalysts?: number | null;
      forward?: boolean;
    };
  }>;
  label?: string;
  valueKind: "usd" | "eps" | "mixed";
}) {
  if (!active || !payload?.length) return null;
  const extra = payload[0]?.payload;
  return (
    <div className="rounded-md border border-zinc-400 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 shadow-lg">
      <div className="mb-1 font-semibold text-zinc-50">
        {label}
        {extra?.forward ? " · consensus" : ""}
      </div>
      {payload
        .filter((item, index, list) => {
          const key = String(item.dataKey ?? item.name ?? "");
          return list.findIndex((other) => String(other.dataKey ?? other.name ?? "") === key) === index;
        })
        .map((item) => {
        const raw = typeof item.value === "number" ? item.value : Number(item.value);
        const key = String(item.dataKey ?? item.name ?? "");
        const formatted =
          !Number.isFinite(raw)
            ? "—"
            : key.toLowerCase().includes("margin")
              ? `${raw.toFixed(1)}%`
              : valueKind === "eps" || key.toLowerCase().includes("eps") || key === "actual" || key === "estimate"
                ? formatMaybeNumber(raw, 2)
                : formatMaybeUsdCompact(raw);
        return (
          <div key={key} className="flex items-center justify-between gap-4 tabular-nums">
            <span style={{ color: item.color ?? "#e4e4e7" }}>{item.name ?? key}</span>
            <span>{formatted}</span>
          </div>
        );
      })}
      {valueKind === "eps" && extra && (extra.estimateLow != null || extra.estimateHigh != null || extra.numAnalysts != null) ? (
        <div className="mt-1 border-t border-zinc-700 pt-1 text-zinc-300">
          {extra.estimateLow != null || extra.estimateHigh != null
            ? `Low–High ${formatMaybeNumber(extra.estimateLow ?? null, 2)} – ${formatMaybeNumber(extra.estimateHigh ?? null, 2)}`
            : null}
          {extra.numAnalysts != null ? ` · ${extra.numAnalysts} analysts` : null}
        </div>
      ) : null}
    </div>
  );
}

function PeriodToggle({ mode, onChange }: { mode: PeriodMode; onChange: (mode: PeriodMode) => void }) {
  return (
    <div className="inline-flex rounded-full border border-zinc-400 bg-zinc-900 p-0.5">
      {(["annual", "quarterly"] as const).map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={
            mode === key
              ? "rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-950"
              : "rounded-full px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          }
        >
          {key === "annual" ? "Annual" : "Quarterly"}
        </button>
      ))}
    </div>
  );
}

function EmptyChart({ message }: { message: string }) {
  return <p className="mt-6 text-sm text-zinc-300">{message}</p>;
}

function buildPerfRows(
  periods: FinancialPeriod[],
  forward: ForwardConsensusSnapshot | null,
  mode: PeriodMode,
  includeForward: boolean,
): PerfRow[] {
  const hist: PerfRow[] = periods.map((row) => ({
    label: row.label,
    periodEnd: row.periodEnd,
    revenue: row.revenue,
    netIncome: row.netIncome,
    netMarginPct: row.netMarginPct,
    forward: false,
  }));
  if (!includeForward || !forward) return hist;
  if (mode === "annual") {
    if (forward.fmpAnnual.length > 0) {
      for (const row of forward.fmpAnnual.slice(0, 3)) {
        hist.push({
          label: row.label || row.date,
          periodEnd: row.date,
          revenue: row.revenueAvg,
          netIncome: row.netIncomeAvg,
          netMarginPct: consensusNetMarginPct(row.netIncomeAvg, row.revenueAvg),
          forward: true,
        });
      }
      return hist;
    }
    const yahoo = yahooPeriod(forward.yahooTrend, "+1y");
    if (yahoo) {
      hist.push({
        label: "FY+1E",
        periodEnd: yahoo.endDate ?? "FY+1E",
        revenue: yahoo.revenue.avg,
        netIncome: null,
        netMarginPct: null,
        forward: true,
      });
    }
    return hist;
  }
  for (const period of ["0q", "+1q"] as const) {
    const row = yahooPeriod(forward.yahooTrend, period);
    if (!row) continue;
    hist.push({
      label: period === "0q" ? "Q0E" : "Q+1E",
      periodEnd: row.endDate ?? period,
      revenue: row.revenue.avg,
      netIncome: null,
      netMarginPct: null,
      forward: true,
    });
  }
  return hist;
}

function buildCashRows(
  periods: FinancialPeriod[],
  implied: ImpliedFcfPoint[],
  forward: ForwardConsensusSnapshot | null,
  mode: PeriodMode,
  includeForward: boolean,
): CashRow[] {
  const hist: CashRow[] = periods.map((row) => ({
    label: row.label,
    periodEnd: row.periodEnd,
    totalDebt: row.totalDebt,
    cash: row.cash,
    freeCashFlow: row.freeCashFlow,
    impliedFcf: null,
    forward: false,
  }));
  if (!includeForward) return hist;
  if (mode === "annual") {
    const byLabel = new Map(implied.map((row) => [row.label, row]));
    const annual = forward?.fmpAnnual ?? [];
    if (annual.length > 0) {
      for (const row of annual.slice(0, 3)) {
        const point = byLabel.get(row.label);
        hist.push({
          label: row.label || row.date,
          periodEnd: row.date,
          totalDebt: null,
          cash: null,
          freeCashFlow: null,
          impliedFcf: point?.impliedFcf ?? null,
          forward: true,
        });
      }
      return hist;
    }
    const point = implied[0];
    if (point) {
      hist.push({
        label: point.label,
        periodEnd: point.date ?? point.label,
        totalDebt: null,
        cash: null,
        freeCashFlow: null,
        impliedFcf: point.impliedFcf,
        forward: true,
      });
    }
    return hist;
  }
  return hist;
}

function HatchDefs() {
  return (
    <defs>
      <pattern id="fwdRevHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="rgba(34,211,238,0.18)" />
        <line x1="0" y1="0" x2="0" y2="6" stroke={REVENUE} strokeWidth="2" />
      </pattern>
      <pattern id="fwdIncHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="rgba(74,222,128,0.18)" />
        <line x1="0" y1="0" x2="0" y2="6" stroke={INCOME} strokeWidth="2" />
      </pattern>
      <pattern id="fwdEpsHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="rgba(228,228,231,0.16)" />
        <line x1="0" y1="0" x2="0" y2="6" stroke={ESTIMATE} strokeWidth="2" />
      </pattern>
      <pattern id="fwdFcfHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="rgba(251,191,36,0.18)" />
        <line x1="0" y1="0" x2="0" y2="6" stroke={IMPLIED_FCF} strokeWidth="2" />
      </pattern>
    </defs>
  );
}

function PerformanceChart({ rows, height }: { rows: PerfRow[]; height: number }) {
  if (rows.length === 0) return <EmptyChart message="No revenue or net income series in SEC XBRL." />;
  return (
    <div className="mt-3 w-full min-w-0" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={height} initialDimension={{ width: 480, height }}>
        <ComposedChart data={rows}>
          <HatchDefs />
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={AXIS} minTickGap={16} />
          <YAxis yAxisId="usd" tick={AXIS} tickFormatter={(v) => formatMaybeUsdCompact(Number(v))} width={56} />
          <YAxis
            yAxisId="pct"
            orientation="right"
            tick={AXIS}
            tickFormatter={(v) => `${Number(v).toFixed(0)}%`}
            width={40}
          />
          <Tooltip content={<ChartTooltip valueKind="mixed" />} />
          <Legend wrapperStyle={{ color: "#e4e4e7", fontSize: 12 }} />
          <Bar yAxisId="usd" dataKey="revenue" name="Revenue" fill={REVENUE} maxBarSize={28}>
            {rows.map((row) => (
              <Cell
                key={`rev-${row.label}`}
                fill={row.forward ? "url(#fwdRevHatch)" : REVENUE}
                stroke={row.forward ? REVENUE : undefined}
                strokeWidth={row.forward ? 1.5 : 0}
              />
            ))}
          </Bar>
          <Bar yAxisId="usd" dataKey="netIncome" name="Net Income" fill={INCOME} maxBarSize={28}>
            {rows.map((row) => (
              <Cell
                key={`ni-${row.label}`}
                fill={row.forward ? "url(#fwdIncHatch)" : INCOME}
                stroke={row.forward ? INCOME : undefined}
                strokeWidth={row.forward ? 1.5 : 0}
              />
            ))}
          </Bar>
          <Line
            yAxisId="pct"
            type="monotone"
            dataKey="netMarginPct"
            name="Net Margin %"
            stroke={MARGIN}
            strokeWidth={2.5}
            dot={{ r: 3, fill: MARGIN }}
            connectNulls={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function WaterfallChart({
  rows,
  selectedEnd,
  onSelect,
  height,
}: {
  rows: FinancialPeriod[];
  selectedEnd: string | null;
  onSelect: (end: string) => void;
  height: number;
}) {
  const period = rows.find((row) => row.periodEnd === selectedEnd) ?? rows[rows.length - 1] ?? null;
  const steps = useMemo(() => (period ? buildProfitWaterfall(period) : []), [period]);
  const chartData = steps.map((step) => ({
    label: step.label,
    base: step.base ?? 0,
    rise: step.rise ?? 0,
    value: step.value,
    kind: step.kind,
    drawable: step.rise != null,
  }));
  if (!period) return <EmptyChart message="No fiscal period available for the waterfall." />;
  return (
    <div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className={COMPANY_LABEL} htmlFor="waterfall-period">
          Period
        </label>
        <select
          id="waterfall-period"
          value={period.periodEnd}
          onChange={(e) => onSelect(e.target.value)}
          className="h-8 rounded-md border border-zinc-400 bg-zinc-900 px-2 text-xs text-zinc-100"
          style={{ colorScheme: "dark" }}
        >
          {rows.map((row) => (
            <option key={row.periodEnd} value={row.periodEnd}>
              {row.label}
            </option>
          ))}
        </select>
      </div>
      {steps.every((step) => step.value == null) ? (
        <EmptyChart message="SEC XBRL is missing the income-statement lines for this period." />
      ) : (
        <div className="mt-3 w-full min-w-0" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={height} initialDimension={{ width: 480, height }}>
            <BarChart data={chartData}>
              <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
                tick={{ ...AXIS, fontSize: 10 }}
                interval={0}
                angle={-28}
                textAnchor="end"
                height={68}
                tickFormatter={(label) =>
                  (
                    {
                      Revenue: "Revenue",
                      "Cost of Revenue": "COGS",
                      "Gross Profit": "Gross",
                      "Operating Expenses": "OpEx",
                      "Operating Income": "OpInc",
                      "Non-Operating / Taxes": "Other",
                      "Net Income": "Net",
                    } as Record<string, string>
                  )[String(label)] ?? String(label)
                }
              />
              <YAxis tick={AXIS} tickFormatter={(v) => formatMaybeUsdCompact(Number(v))} width={56} />
              <Tooltip
                cursor={{ fill: "rgba(228,228,231,0.08)" }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload.find((item) => item.dataKey === "rise")?.payload as
                    | { value?: number | null }
                    | undefined;
                  return (
                    <div className="rounded-md border border-zinc-400 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 shadow-lg">
                      <div className="mb-1 font-semibold text-zinc-50">{label}</div>
                      <div className="tabular-nums text-zinc-100">{formatMaybeUsdCompact(row?.value ?? null)}</div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="base" stackId="wf" fill="transparent" />
              <Bar dataKey="rise" stackId="wf" maxBarSize={36}>
                {chartData.map((row) => (
                  <Cell
                    key={row.label}
                    fill={
                      !row.drawable
                        ? "transparent"
                        : row.kind === "total"
                          ? WATERFALL_TOTAL
                          : (row.value ?? 0) < 0
                            ? WATERFALL_DOWN
                            : WATERFALL_UP
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function DebtCashChart({
  rows,
  height,
  showImplied,
}: {
  rows: CashRow[];
  height: number;
  showImplied: boolean;
}) {
  const hasAny = rows.some(
    (row) => row.totalDebt != null || row.cash != null || row.freeCashFlow != null || (showImplied && row.impliedFcf != null),
  );
  if (!hasAny) return <EmptyChart message="No debt, cash, or free cash flow figures in SEC XBRL." />;
  return (
    <div className="mt-3 w-full min-w-0" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={height} initialDimension={{ width: 480, height }}>
        <BarChart data={rows}>
          <HatchDefs />
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={AXIS} minTickGap={16} />
          <YAxis tick={AXIS} tickFormatter={(v) => formatMaybeUsdCompact(Number(v))} width={56} />
          <Tooltip content={<ChartTooltip valueKind="usd" />} />
          <Legend wrapperStyle={{ color: "#e4e4e7", fontSize: 12 }} />
          <Bar dataKey="totalDebt" name="Total Debt" fill={DEBT} maxBarSize={22} />
          <Bar dataKey="cash" name="Cash & Equivalents" fill={CASH} maxBarSize={22} />
          <Bar dataKey="freeCashFlow" name="Free Cash Flow" fill={FCF} maxBarSize={22} />
          {showImplied ? (
            <Bar dataKey="impliedFcf" name={IMPLIED_FCF_LABEL} fill="url(#fwdFcfHatch)" maxBarSize={22}>
              {rows.map((row) => (
                <Cell
                  key={`ifc-${row.label}`}
                  fill={row.impliedFcf == null ? "transparent" : "url(#fwdFcfHatch)"}
                  stroke={IMPLIED_FCF}
                  strokeWidth={row.impliedFcf == null ? 0 : 1.5}
                />
              ))}
            </Bar>
          ) : null}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function EpsChart({ rows, height }: { rows: EpsPoint[]; height: number }) {
  const hasAny = rows.some((row) => row.actual != null || row.estimate != null);
  if (!hasAny) return <EmptyChart message="No EPS actuals or consensus estimates available." />;
  return (
    <div>
      <div className="mt-3 w-full min-w-0" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={height} initialDimension={{ width: 480, height }}>
          <ComposedChart data={rows}>
            <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
            <XAxis dataKey="label" tick={AXIS} minTickGap={16} />
            <YAxis tick={AXIS} tickFormatter={(v) => Number(v).toFixed(2)} width={44} />
            <Tooltip content={<ChartTooltip valueKind="eps" />} />
            <Legend wrapperStyle={{ color: "#e4e4e7", fontSize: 12 }} />
            <HatchDefs />
            <Bar dataKey="actual" name="Reported EPS" fill={ACTUAL} maxBarSize={22} />
            <Bar dataKey="estimate" name="Consensus Estimate" fill={ESTIMATE} maxBarSize={22}>
              {rows.map((row) => (
                <Cell
                  key={`eps-${row.label}`}
                  fill={row.forward ? "url(#fwdEpsHatch)" : ESTIMATE}
                  stroke={row.forward ? ESTIMATE : undefined}
                  strokeWidth={row.forward ? 1.5 : 0}
                />
              ))}
            </Bar>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {rows.map((row) =>
          row.result ? (
            <span
              key={row.label}
              className={
                "rounded px-1.5 py-0.5 text-[11px] font-semibold " +
                (row.result === "beat"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : row.result === "miss"
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-zinc-700 text-zinc-200")
              }
            >
              {row.label} {row.result}
              {row.surprisePct != null ? ` ${formatMaybePct(row.surprisePct, 1, true)}` : ""}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

export function CompanyFinancialsCharts({
  symbol,
  compact = false,
}: {
  symbol: string;
  compact?: boolean;
}) {
  const [mode, setMode] = useState<PeriodMode>("annual");
  const [data, setData] = useState<FinancialsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [waterfallEnd, setWaterfallEnd] = useState<string | null>(null);
  const [includeForward, setIncludeForward] = useState(true);
  const [showImpliedFcf, setShowImpliedFcf] = useState(true);

  useEffect(() => {
    let cancel = false;
    void fetch(`/api/terminal/company-financials?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" })
      .then((r) => r.json() as Promise<FinancialsResponse>)
      .then((json) => {
        if (cancel) return;
        if (json.ok === false) throw new Error(json.error ?? "Financials unavailable");
        setData(json);
        setError(null);
      })
      .catch((e) => {
        if (!cancel) {
          setData(null);
          setError(e instanceof Error ? e.message : String(e));
        }
      });
    return () => {
      cancel = true;
    };
  }, [symbol]);

  const periods = useMemo(
    () => (mode === "annual" ? data?.annual ?? [] : data?.quarterly ?? []),
    [mode, data?.annual, data?.quarterly],
  );
  const epsAll = mode === "annual" ? data?.epsAnnual ?? [] : data?.epsQuarterly ?? [];
  const hasForward = snapshotHasConsensus(data?.forward ?? null);
  const showForward = includeForward && hasForward;
  const eps = showForward ? epsAll : epsAll.filter((row) => !row.forward);
  const perfRows = useMemo(
    () => buildPerfRows(periods, data?.forward ?? null, mode, showForward),
    [periods, data?.forward, mode, showForward],
  );
  const cashRows = useMemo(
    () => buildCashRows(periods, data?.impliedFcf ?? [], data?.forward ?? null, mode, showForward && showImpliedFcf),
    [periods, data?.impliedFcf, data?.forward, mode, showForward, showImpliedFcf],
  );
  const height = compact ? 180 : 240;
  const lastPeriodEnd = periods[periods.length - 1]?.periodEnd ?? null;
  const selectedWaterfallEnd =
    waterfallEnd && periods.some((row) => row.periodEnd === waterfallEnd) ? waterfallEnd : lastPeriodEnd;

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-zinc-50">{compact ? "Financials snapshot" : "Financials"}</div>
          <p className="mt-1 text-sm text-zinc-300">
            SEC EDGAR XBRL companyfacts. Missing tags stay blank.
            {data?.stale ? " Showing cached figures while a refresh runs." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodToggle mode={mode} onChange={setMode} />
          <label className="flex items-center gap-2 rounded-full border border-zinc-400 bg-zinc-900 px-3 py-1 text-xs text-zinc-100">
            <input
              type="checkbox"
              checked={includeForward && hasForward}
              disabled={!hasForward}
              onChange={(event) => setIncludeForward(event.target.checked)}
            />
            Include Forward Estimates
          </label>
          {compact ? (
            <Link href={companyPageHref(symbol, "financials")} className="text-xs font-semibold text-cyan-300 hover:underline">
              Full financials →
            </Link>
          ) : null}
        </div>
      </div>
      {error ? <p className="text-sm text-amber-200">{error}</p> : null}
      <div className={"grid gap-4 " + (compact ? "lg:grid-cols-2" : "lg:grid-cols-2")}>
        <div className={COMPANY_CARD}>
          <div className="text-sm font-semibold text-zinc-50">Performance</div>
          <p className={COMPANY_LABEL}>
            Revenue, net income, and net margin
            {showForward ? " · hatched bars are FY consensus, not reported actuals" : ""}
          </p>
          <PerformanceChart rows={perfRows} height={height} />
        </div>
        <div className={COMPANY_CARD}>
          <div className="text-sm font-semibold text-zinc-50">Revenue to Profit Conversion</div>
          <p className={COMPANY_LABEL}>Waterfall for the selected period</p>
          <WaterfallChart rows={periods} selectedEnd={selectedWaterfallEnd} onSelect={setWaterfallEnd} height={height} />
        </div>
        <div className={COMPANY_CARD}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-zinc-50">Debt vs Free Cash Flow vs Cash</div>
              <p className={COMPANY_LABEL}>Balance sheet cash and debt with free cash flow</p>
            </div>
            <label
              className="flex items-center gap-2 rounded-full border border-zinc-400 bg-zinc-900 px-3 py-1 text-xs text-zinc-100"
              title={IMPLIED_FCF_FORMULA}
            >
              <input
                type="checkbox"
                checked={showImpliedFcf && hasForward}
                disabled={!hasForward}
                onChange={(event) => setShowImpliedFcf(event.target.checked)}
              />
              {IMPLIED_FCF_LABEL}
            </label>
          </div>
          {showImpliedFcf && hasForward ? (
            <p className="mt-1 text-xs text-amber-200">
              {IMPLIED_FCF_LABEL}: {IMPLIED_FCF_FORMULA}. This is not Street FCF consensus.
            </p>
          ) : null}
          <DebtCashChart rows={cashRows} height={height} showImplied={showImpliedFcf && showForward} />
        </div>
        <div className={COMPANY_CARD}>
          <div className="text-sm font-semibold text-zinc-50">EPS — Actual vs Estimate</div>
          <p className={COMPANY_LABEL}>
            Reported diluted EPS against consensus
            {showForward ? " · forward bars show Low–High and analyst count on hover" : ""}
          </p>
          <EpsChart rows={eps} height={height} />
        </div>
      </div>
    </div>
  );
}
