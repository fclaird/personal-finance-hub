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

function ChartTooltip({
  active,
  payload,
  label,
  valueKind,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number | string | null; color?: string; dataKey?: string }>;
  label?: string;
  valueKind: "usd" | "eps" | "mixed";
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-zinc-400 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 shadow-lg">
      <div className="mb-1 font-semibold text-zinc-50">{label}</div>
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

function PerformanceChart({ rows, height }: { rows: FinancialPeriod[]; height: number }) {
  if (rows.length === 0) return <EmptyChart message="No revenue or net income series in SEC XBRL." />;
  return (
    <div className="mt-3 w-full min-w-0" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={height} initialDimension={{ width: 480, height }}>
        <ComposedChart data={rows}>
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
          <Bar yAxisId="usd" dataKey="revenue" name="Revenue" fill={REVENUE} maxBarSize={28} />
          <Bar yAxisId="usd" dataKey="netIncome" name="Net Income" fill={INCOME} maxBarSize={28} />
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

function DebtCashChart({ rows, height }: { rows: FinancialPeriod[]; height: number }) {
  const hasAny = rows.some((row) => row.totalDebt != null || row.cash != null || row.freeCashFlow != null);
  if (!hasAny) return <EmptyChart message="No debt, cash, or free cash flow figures in SEC XBRL." />;
  return (
    <div className="mt-3 w-full min-w-0" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={height} initialDimension={{ width: 480, height }}>
        <BarChart data={rows}>
          <CartesianGrid stroke={GRID} strokeDasharray="3 3" />
          <XAxis dataKey="label" tick={AXIS} minTickGap={16} />
          <YAxis tick={AXIS} tickFormatter={(v) => formatMaybeUsdCompact(Number(v))} width={56} />
          <Tooltip content={<ChartTooltip valueKind="usd" />} />
          <Legend wrapperStyle={{ color: "#e4e4e7", fontSize: 12 }} />
          <Bar dataKey="totalDebt" name="Total Debt" fill={DEBT} maxBarSize={22} />
          <Bar dataKey="cash" name="Cash & Equivalents" fill={CASH} maxBarSize={22} />
          <Bar dataKey="freeCashFlow" name="Free Cash Flow" fill={FCF} maxBarSize={22} />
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
            <Bar dataKey="actual" name="Reported EPS" fill={ACTUAL} maxBarSize={22} />
            <Bar dataKey="estimate" name="Consensus Estimate" fill={ESTIMATE} maxBarSize={22} />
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

  const periods = mode === "annual" ? data?.annual ?? [] : data?.quarterly ?? [];
  const eps = mode === "annual" ? data?.epsAnnual ?? [] : data?.epsQuarterly ?? [];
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
          <p className={COMPANY_LABEL}>Revenue, net income, and net margin</p>
          <PerformanceChart rows={periods} height={height} />
        </div>
        <div className={COMPANY_CARD}>
          <div className="text-sm font-semibold text-zinc-50">Revenue to Profit Conversion</div>
          <p className={COMPANY_LABEL}>Waterfall for the selected period</p>
          <WaterfallChart rows={periods} selectedEnd={selectedWaterfallEnd} onSelect={setWaterfallEnd} height={height} />
        </div>
        <div className={COMPANY_CARD}>
          <div className="text-sm font-semibold text-zinc-50">Debt vs Free Cash Flow vs Cash</div>
          <p className={COMPANY_LABEL}>Balance sheet cash and debt with free cash flow</p>
          <DebtCashChart rows={periods} height={height} />
        </div>
        <div className={COMPANY_CARD}>
          <div className="text-sm font-semibold text-zinc-50">EPS — Actual vs Estimate</div>
          <p className={COMPANY_LABEL}>Reported diluted EPS against consensus</p>
          <EpsChart rows={eps} height={height} />
        </div>
      </div>
    </div>
  );
}
