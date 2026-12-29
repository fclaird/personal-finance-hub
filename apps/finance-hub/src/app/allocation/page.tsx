"use client";

import { PAGE_FRAME } from "@/app/components/pageFrame";
import Link from "next/link";
import { useMemo, useState } from "react";

import { AccountPositionsForAllocation } from "@/app/components/AccountPositionsForAllocation";
import { GuardrailsCashFlowPanel } from "@/app/components/allocation/GuardrailsCashFlowPanel";
import { HeldWeights } from "@/app/components/allocation/HeldWeights";
import { DraggableColumnHeader, DRAGGABLE_COLUMN_HEADER_GRAB_CLASS } from "@/app/components/DraggableColumnHeader";
import { ColumnLabel } from "@/app/components/ColumnLabel";
import { DraggableTileLayout } from "@/app/components/DraggableTileLayout";
import { EditablePageHeading } from "@/app/components/EditableHeading";
import { SymbolLink } from "@/app/components/SymbolLink";
import { AllocationWeightingChart } from "@/app/components/allocation/AllocationWeightingChart";
import { FinancePiePanel } from "@/app/components/FinancePiePanel";
import { useSchwabRefreshCoordinator } from "@/hooks/useSchwabRefreshCoordinator";
import { usePrivacy } from "@/app/components/PrivacyProvider";
import { assignEarthToneColorsBySymbols } from "@/lib/charts/pieEarthTones";
import { formatUsd2 } from "@/lib/format";
import { usePersistedColumnOrder } from "@/lib/usePersistedColumnOrder";
import { posNegClass } from "@/lib/terminal/colors";

type ExposureRow = {
  underlyingSymbol: string;
  spotMarketValue: number;
  heldShares: number;
  syntheticMarketValue: number;
  syntheticShares: number;
  /** Options liquidating value: sum of option contract `market_value` for this underlying. */
  optionsMarkMarketValue: number;
};

type SortColumn =
  | "underlying"
  | "spot"
  | "synthetic"
  | "optionsLiquidating"
  | "netLiquidating"
  | "net"
  | "syntheticShares"
  | "heldShares"
  | "netShares"
  | "pct";
type ClassSortColumn = "key" | "mv" | "weight";

const DEFAULT_EXPOSURE_COLUMN_ORDER: readonly SortColumn[] = [
  "underlying",
  "spot",
  "synthetic",
  "optionsLiquidating",
  "netLiquidating",
  "net",
  "syntheticShares",
  "heldShares",
  "netShares",
  "pct",
];

const EXPOSURE_COLUMN_TABLE_KEY = "fh.allocation.exposureColumns.v1";

const EXPOSURE_COLUMN_LABEL: Record<SortColumn, string> = {
  underlying: "Underlying",
  spot: "Spot MV",
  synthetic: "Synthetic MV",
  optionsLiquidating: "Options liquidating value",
  netLiquidating: "Net liquidating value",
  net: "Net MV",
  syntheticShares: "Synthetic shares",
  heldShares: "Held shares",
  netShares: "Net shares",
  pct: "% of total",
};

type PieMetric = "spot" | "synthetic" | "net";

function sliceMv(r: ExposureRow, metric: PieMetric): number {
  switch (metric) {
    case "spot":
      return r.spotMarketValue;
    case "synthetic":
      return r.syntheticMarketValue;
    case "net":
      return r.spotMarketValue + r.syntheticMarketValue;
    default:
      return 0;
  }
}

function chartSyntheticMv(r: ExposureRow, basis: "delta" | "mark"): number {
  return basis === "mark" ? r.optionsMarkMarketValue : r.syntheticMarketValue;
}

/** Spot (shares) MV + options liquidating value (contract marks). */
function netLiquidatingMv(r: ExposureRow): number {
  return r.spotMarketValue + r.optionsMarkMarketValue;
}

function netShares(r: ExposureRow) {
  return (r.heldShares ?? 0) + (r.syntheticShares ?? 0);
}

const PIE_METRIC_LABEL: Record<PieMetric, string> = {
  spot: "Spot",
  synthetic: "Synthetic",
  net: "Net",
};

const PCT2 = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function usd2Masked(v: number, masked: boolean) {
  return formatUsd2(v, { mask: masked });
}

function SortHeaderBtn<T extends string>({
  col,
  tableKey,
  defaultLabel,
  sortColumn,
  sortAsc,
  onToggle,
  align = "left",
}: {
  col: T;
  tableKey: string;
  defaultLabel: string;
  sortColumn: T;
  sortAsc: boolean;
  onToggle: (col: T) => void;
  align?: "left" | "right";
}) {
  const active = sortColumn === col;
  const arrow = active ? (sortAsc ? " ▲" : " ▼") : "";
  return (
    <button
      type="button"
      onClick={() => onToggle(col)}
      className={
        "inline-flex w-full items-center gap-1 hover:underline underline-offset-4 " +
        (align === "right" ? "justify-end" : "justify-start")
      }
    >
      <ColumnLabel tableKey={tableKey} columnId={col} defaultLabel={defaultLabel} />
      <span className="text-[10px] opacity-70">{arrow}</span>
    </button>
  );
}

function SortTh<T extends string>({
  col,
  label,
  sortColumn,
  sortAsc,
  onToggle,
  className,
}: {
  col: T;
  label: string;
  sortColumn: T;
  sortAsc: boolean;
  onToggle: (col: T) => void;
  className?: string;
}) {
  const active = sortColumn === col;
  const arrow = active ? (sortAsc ? " ▲" : " ▼") : "";
  const ariaSort = active ? (sortAsc ? "ascending" : "descending") : "none";
  return (
    <th className={className} aria-sort={ariaSort}>
      <button
        type="button"
        onClick={() => onToggle(col)}
        className="inline-flex items-center gap-1 hover:underline underline-offset-4"
      >
        <span>{label}</span>
        <span className="text-[10px] opacity-70">{arrow}</span>
      </button>
    </th>
  );
}

function AccountAssetClassTable({
  rows,
  masked,
}: {
  rows: Array<{ key: string; marketValue: number; weight: number }>;
  masked: boolean;
}) {
  const [col, setCol] = useState<ClassSortColumn>("mv");
  const [asc, setAsc] = useState(false);

  function toggle(c: ClassSortColumn) {
    if (col === c) setAsc(!asc);
    else {
      setCol(c);
      setAsc(c === "key" ? true : false);
    }
  }

  const totalMv = useMemo(() => rows.reduce((s, r) => s + (r.marketValue ?? 0), 0), [rows]);

  const sorted = useMemo(() => {
    const a = [...rows];
    a.sort((x, y) => {
      let cmp = 0;
      switch (col) {
        case "key":
          cmp = x.key.localeCompare(y.key, undefined, { numeric: true, sensitivity: "base" });
          break;
        case "mv":
          cmp = x.marketValue - y.marketValue;
          break;
        case "weight":
          cmp = x.weight - y.weight;
          break;
      }
      if (cmp === 0) cmp = x.key.localeCompare(y.key);
      return asc ? cmp : -cmp;
    });
    return a;
  }, [rows, col, asc]);

  return (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b border-zinc-300 text-left text-zinc-600 dark:border-white/20 dark:text-zinc-400">
          <SortTh
            col="key"
            label="Class"
            sortColumn={col}
            sortAsc={asc}
            onToggle={toggle}
            className="py-2 pr-4 font-medium"
          />
          <SortTh
            col="mv"
            label="Market value"
            sortColumn={col}
            sortAsc={asc}
            onToggle={toggle}
            className="py-2 pr-4 text-right font-medium"
          />
          <SortTh
            col="weight"
            label="Weight"
            sortColumn={col}
            sortAsc={asc}
            onToggle={toggle}
            className="py-2 pr-4 text-right font-medium"
          />
        </tr>
      </thead>
      <tbody>
        {rows.length ? (
          <tr className="border-b border-zinc-200 bg-zinc-50/60 font-semibold text-zinc-900 dark:border-white/20 dark:bg-white/5 dark:text-zinc-100">
            <td className="py-2 pr-4">TOTAL</td>
            <td className={"py-2 pr-4 text-right tabular-nums " + posNegClass(totalMv)}>{usd2Masked(totalMv, masked)}</td>
            <td className="py-2 pr-4 text-right tabular-nums">100.00%</td>
          </tr>
        ) : null}
        {sorted.map((b) => (
          <tr key={b.key} className="border-b border-zinc-200 dark:border-white/20">
            <td className="py-2 pr-4 font-medium">{b.key}</td>
            <td className={"py-2 pr-4 text-right tabular-nums " + posNegClass(b.marketValue)}>{usd2Masked(b.marketValue, masked)}</td>
            <td className="py-2 pr-4 text-right tabular-nums">{PCT2.format(b.weight * 100)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Second line of pie card title when weight mode is not full net. */
function pieMetricChartSubtitle(metric: PieMetric): string {
  switch (metric) {
    case "spot":
      return "Spot";
    case "synthetic":
      return "Synthetic";
    case "net":
      return "Spot + synthetic";
    default:
      return "";
  }
}

export default function AllocationPage() {
  const privacy = usePrivacy();
  const [rows, setRows] = useState<ExposureRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pieView, setPieView] = useState<"net" | "retirement" | "brokerage" | "529">("net");
  const [pieMetric, setPieMetric] = useState<PieMetric>("net");
  /** Pie + bar charts only: delta-weighted synthetic MV vs options liquidating value (contract marks). Table % / Net MV stay delta-based. */
  const [syntheticChartBasis, setSyntheticChartBasis] = useState<"delta" | "mark">("delta");
  const [detail, setDetail] = useState<
    Map<
      string,
      {
        impliedPrice: number | null;
        syntheticShares: number | null;
        syntheticMarketValue: number | null;
        contributors: Array<{ optionSymbol: string; quantity: number; delta: number | null; syntheticShares: number }>;
      }
    >
  >(new Map());
  const [sortColumn, setSortColumn] = useState<SortColumn>("net");
  const [sortAsc, setSortAsc] = useState(false);
  const [classSortColumn, setClassSortColumn] = useState<ClassSortColumn>("mv");
  const [classSortAsc, setClassSortAsc] = useState(false);
  const [assetClass, setAssetClass] = useState<Array<{ key: string; marketValue: number; weight: number }>>([]);
  const [accounts, setAccounts] = useState<
    Array<{
      accountId: string;
      accountName: string;
      totalMarketValue: number;
      byAssetClass: Array<{ key: string; marketValue: number; weight: number }>;
    }>
  >([]);
  const [exposureBuckets, setExposureBuckets] = useState<
    Array<{
      bucketKey: "brokerage" | "retirement" | "529";
      exposure: ExposureRow[];
    }>
  >([]);
  const { order: exposureColumnOrder, moveColumn: moveExposureColumn } = usePersistedColumnOrder(
    EXPOSURE_COLUMN_TABLE_KEY,
    DEFAULT_EXPOSURE_COLUMN_ORDER,
  );

  async function load() {
    setError(null);
    const pageDataResp = await fetch(`/api/allocation/page-data?synthetic=1`);

    async function safeJson(resp: Response) {
      const text = await resp.text();
      try {
        return JSON.parse(text) as unknown;
      } catch {
        const url = resp.url || "(unknown url)";
        throw new Error(
          `Non-JSON response (${resp.status}) from ${url}: ${text ? text.slice(0, 300) : "(empty body)"}`,
        );
      }
    }

    const pageDataJson = (await safeJson(pageDataResp)) as {
      ok: boolean;
      exposure?: ExposureRow[];
      buckets?: Array<{ bucketKey: "brokerage" | "retirement" | "529"; exposure: ExposureRow[] }>;
      byAssetClass?: Array<{ key: string; marketValue: number; weight: number }>;
      accounts?: Array<{
        accountId: string;
        accountName: string;
        totalMarketValue: number;
        byAssetClass: Array<{ key: string; marketValue: number; weight: number }>;
      }>;
      error?: string;
    };
    if (!pageDataJson.ok) throw new Error(pageDataJson.error ?? "Failed to load allocation page data");
    setRows(
      (pageDataJson.exposure ?? []).map((r) => ({
        ...r,
        optionsMarkMarketValue: typeof r.optionsMarkMarketValue === "number" ? r.optionsMarkMarketValue : 0,
      })),
    );

    setAssetClass(pageDataJson.byAssetClass ?? []);
    setAccounts(pageDataJson.accounts ?? []);
    setExposureBuckets(
      (pageDataJson.buckets ?? []).map((b) => ({
        ...b,
        exposure: (b.exposure ?? []).map((r) => ({
          ...r,
          optionsMarkMarketValue: typeof r.optionsMarkMarketValue === "number" ? r.optionsMarkMarketValue : 0,
        })),
      })),
    );
  }

  useSchwabRefreshCoordinator({
    onTick: () => load().catch((e) => setError(e instanceof Error ? e.message : String(e))),
  });

  function toggleSort(col: SortColumn) {
    if (sortColumn === col) setSortAsc(!sortAsc);
    else {
      setSortColumn(col);
      // Default: strings asc, numbers desc.
      setSortAsc(col === "underlying" ? true : false);
    }
  }

  function toggleClassSort(col: ClassSortColumn) {
    if (classSortColumn === col) setClassSortAsc(!classSortAsc);
    else {
      setClassSortColumn(col);
      setClassSortAsc(col === "key" ? true : false);
    }
  }

  const sortedAssetClass = useMemo(() => {
    const a = [...assetClass];
    a.sort((x, y) => {
      let cmp = 0;
      switch (classSortColumn) {
        case "key":
          cmp = x.key.localeCompare(y.key, undefined, { numeric: true, sensitivity: "base" });
          break;
        case "mv":
          cmp = x.marketValue - y.marketValue;
          break;
        case "weight":
          cmp = x.weight - y.weight;
          break;
      }
      if (cmp === 0) cmp = x.key.localeCompare(y.key);
      return classSortAsc ? cmp : -cmp;
    });
    return a;
  }, [assetClass, classSortColumn, classSortAsc]);

  const scopedRows = useMemo(() => {
    if (pieView === "net") return rows;
    const b = exposureBuckets.find((x) => x.bucketKey === pieView);
    return b?.exposure ?? [];
  }, [rows, exposureBuckets, pieView]);

  /** Whole-portfolio synthetic MV (for hint when Net vs Spot would match). */
  const portfolioSynthMv = useMemo(() => rows.reduce((s, r) => s + r.syntheticMarketValue, 0), [rows]);
  const hasOptionContractMarks = useMemo(
    () => rows.some((r) => Math.abs(r.optionsMarkMarketValue) > 1e-6),
    [rows],
  );
  const showSyntheticZeroHint =
    rows.length > 0 && Math.abs(portfolioSynthMv) < 1e-6 && hasOptionContractMarks;

  /** Exposure table follows the same Scope filter as the charts. */
  const tableRows = scopedRows;

  const taxBucketsBySymbol = useMemo(() => {
    const map = new Map<string, Array<"brokerage" | "retirement" | "529">>();
    for (const bucket of exposureBuckets) {
      for (const row of bucket.exposure) {
        const sym = row.underlyingSymbol.trim().toUpperCase();
        const list = map.get(sym) ?? [];
        if (!list.includes(bucket.bucketKey)) list.push(bucket.bucketKey);
        map.set(sym, list);
      }
    }
    return map;
  }, [exposureBuckets]);

  /** Denominator for % + pie for active metric + scope. */
  const scopedMetricTotal = useMemo(() => scopedRows.reduce((s, r) => s + sliceMv(r, pieMetric), 0), [scopedRows, pieMetric]);

  /** Denominator for % column in the scoped exposure table. */
  const tableMetricTotal = scopedMetricTotal;

  const chartScopedRows = useMemo(
    () =>
      scopedRows.map((r) => ({
        ...r,
        syntheticMarketValue: chartSyntheticMv(r, syntheticChartBasis),
      })),
    [scopedRows, syntheticChartBasis],
  );

  const chartScopedMetricTotal = useMemo(
    () => chartScopedRows.reduce((s, r) => s + sliceMv(r, pieMetric), 0),
    [chartScopedRows, pieMetric],
  );

  /** One color per underlying (pie size order) shared by pie, bars, and history line. */
  const chartSymbolColors = useMemo(() => {
    const ordered = [...chartScopedRows]
      .sort(
        (a, b) =>
          sliceMv(b, pieMetric) - sliceMv(a, pieMetric) ||
          a.underlyingSymbol.localeCompare(b.underlyingSymbol, undefined, { sensitivity: "base" }),
      )
      .map((r) => r.underlyingSymbol.trim())
      .filter(Boolean);
    return assignEarthToneColorsBySymbols(ordered);
  }, [chartScopedRows, pieMetric]);

  const sortedRows = useMemo(() => {
    const rs = [...tableRows];
    const getNet = (r: ExposureRow) => r.spotMarketValue + r.syntheticMarketValue;
    const getPct = (r: ExposureRow) => (tableMetricTotal ? sliceMv(r, pieMetric) / tableMetricTotal : 0);
    rs.sort((a, b) => {
      let cmp = 0;
      switch (sortColumn) {
        case "underlying":
          cmp = a.underlyingSymbol.localeCompare(b.underlyingSymbol, undefined, { numeric: true, sensitivity: "base" });
          break;
        case "spot":
          cmp = a.spotMarketValue - b.spotMarketValue;
          break;
        case "synthetic":
          cmp = a.syntheticMarketValue - b.syntheticMarketValue;
          break;
        case "optionsLiquidating":
          cmp = a.optionsMarkMarketValue - b.optionsMarkMarketValue;
          break;
        case "netLiquidating":
          cmp = netLiquidatingMv(a) - netLiquidatingMv(b);
          break;
        case "net":
          cmp = getNet(a) - getNet(b);
          break;
        case "syntheticShares":
          cmp = a.syntheticShares - b.syntheticShares;
          break;
        case "heldShares":
          cmp = (a.heldShares ?? 0) - (b.heldShares ?? 0);
          break;
        case "netShares":
          cmp = netShares(a) - netShares(b);
          break;
        case "pct":
          cmp = getPct(a) - getPct(b);
          break;
      }
      if (cmp === 0) cmp = a.underlyingSymbol.localeCompare(b.underlyingSymbol);
      return sortAsc ? cmp : -cmp;
    });
    return rs;
  }, [tableRows, sortColumn, sortAsc, tableMetricTotal, pieMetric]);

  async function ensureDetail(underlying: string) {
    const sym = (underlying ?? "").trim().toUpperCase();
    if (!sym) return;
    if (detail.has(sym)) return;
    try {
      const resp = await fetch(`/api/exposure/details?underlying=${encodeURIComponent(sym)}`, { cache: "no-store" });
      const json = (await resp.json()) as {
        ok: boolean;
        impliedPrice?: number | null;
        syntheticShares?: number | null;
        syntheticMarketValue?: number | null;
        contributors?: Array<{ optionSymbol: string; quantity: number; delta: number | null; syntheticShares: number }>;
      };
      if (!json.ok) return;
      setDetail((prev) => {
        const next = new Map(prev);
        next.set(sym, {
          impliedPrice: json.impliedPrice ?? null,
          syntheticShares: json.syntheticShares ?? null,
          syntheticMarketValue: json.syntheticMarketValue ?? null,
          contributors: json.contributors ?? [],
        });
        return next;
      });
    } catch {
      // ignore
    }
  }

  function exposureHeaderCell(col: SortColumn) {
    const align = col === "underlying" ? "left" : "right";
    const ariaSort = sortColumn === col ? (sortAsc ? "ascending" : "descending") : "none";
    return (
      <DraggableColumnHeader
        key={col}
        colId={col}
        columnOrder={exposureColumnOrder}
        moveColumn={moveExposureColumn}
        aria-sort={ariaSort}
        className={
          `py-2 pr-4 font-medium ${align === "right" ? "text-right" : "text-left"} ${DRAGGABLE_COLUMN_HEADER_GRAB_CLASS}`
        }
      >
        <SortHeaderBtn
          col={col}
          tableKey={EXPOSURE_COLUMN_TABLE_KEY}
          defaultLabel={EXPOSURE_COLUMN_LABEL[col]}
          sortColumn={sortColumn}
          sortAsc={sortAsc}
          onToggle={toggleSort}
          align={align}
        />
      </DraggableColumnHeader>
    );
  }

  function exposureDataCell(col: SortColumn, r: ExposureRow) {
    const netMv = r.spotMarketValue + r.syntheticMarketValue;
    const netLiq = netLiquidatingMv(r);
    const pct = tableMetricTotal ? sliceMv(r, pieMetric) / tableMetricTotal : 0;
    switch (col) {
      case "underlying": {
        const badges = taxBucketsBySymbol.get(r.underlyingSymbol.trim().toUpperCase()) ?? [];
        const badgeLabel = (key: "brokerage" | "retirement" | "529") =>
          key === "brokerage" ? "Taxable" : key === "retirement" ? "IRA" : "529";
        return (
          <td key={col} className="py-2 pr-4 font-medium">
            <div className="flex flex-wrap items-center gap-1.5">
              <SymbolLink symbol={r.underlyingSymbol}>{r.underlyingSymbol}</SymbolLink>
              {badges.map((key) => (
                <span
                  key={key}
                  className="rounded-full border border-zinc-400 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-200"
                >
                  {badgeLabel(key)}
                </span>
              ))}
            </div>
          </td>
        );
      }
      case "spot":
        return (
          <td key={col} className={"py-2 pr-4 text-right tabular-nums " + posNegClass(r.spotMarketValue)}>
            {usd2Masked(r.spotMarketValue, privacy.masked)}
          </td>
        );
      case "synthetic":
        return (
          <td
            key={col}
            className={"py-2 pr-4 text-right tabular-nums " + posNegClass(r.syntheticMarketValue)}
            onMouseEnter={() => void ensureDetail(r.underlyingSymbol)}
            title={(() => {
              const d = detail.get(r.underlyingSymbol.trim().toUpperCase());
              if (!d) return "Hover to load synthetic MV breakdown";
              const px = d.impliedPrice;
              const pxStr = px == null ? "n/a" : `$${px.toFixed(2)}`;
              const sharesStr = d.syntheticShares == null ? "n/a" : d.syntheticShares.toFixed(2);
              const lines = [
                `Synthetic MV breakdown for ${r.underlyingSymbol}`,
                `syntheticShares = Σ(positionQty × 100 × delta) = ${sharesStr}`,
                `impliedPrice = ${pxStr}`,
                `syntheticMV = syntheticShares × impliedPrice`,
                `(implied price is portfolio-wide VWAP from non-option shares, same as the breakdown API.)`,
                ``,
                `Top contributors:`,
                ...d.contributors.slice(0, 8).map((c) => {
                  const dlt = c.delta == null ? "—" : c.delta.toFixed(3);
                  return `${c.optionSymbol} | qty=${c.quantity} | delta=${dlt} | contribShares=${c.syntheticShares.toFixed(2)}`;
                }),
              ];
              return lines.join("\n");
            })()}
          >
            {usd2Masked(r.syntheticMarketValue, privacy.masked)}
          </td>
        );
      case "optionsLiquidating":
        return (
          <td key={col} className={"py-2 pr-4 text-right tabular-nums " + posNegClass(r.optionsMarkMarketValue)}>
            {usd2Masked(r.optionsMarkMarketValue, privacy.masked)}
          </td>
        );
      case "netLiquidating":
        return (
          <td key={col} className={"py-2 pr-4 text-right tabular-nums " + posNegClass(netLiq)}>
            {usd2Masked(netLiq, privacy.masked)}
          </td>
        );
      case "net":
        return (
          <td key={col} className="py-2 pr-4 text-right tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
            <span className={posNegClass(netMv)}>{usd2Masked(netMv, privacy.masked)}</span>
          </td>
        );
      case "syntheticShares":
        return (
          <td key={col} className={"py-2 pr-4 text-right tabular-nums " + posNegClass(r.syntheticShares)}>
            {(Number.isFinite(r.syntheticShares) ? r.syntheticShares : 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </td>
        );
      case "heldShares":
        return (
          <td key={col} className={"py-2 pr-4 text-right tabular-nums " + posNegClass(r.heldShares ?? 0)}>
            {(r.heldShares ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </td>
        );
      case "netShares":
        return (
          <td key={col} className={"py-2 pr-4 text-right tabular-nums " + posNegClass(netShares(r))}>
            {netShares(r).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </td>
        );
      case "pct":
        return <td key={col} className="py-2 pr-4 text-right tabular-nums">{PCT2.format(pct * 100)}%</td>;
      default: {
        const _exhaustive: never = col;
        return _exhaustive;
      }
    }
  }

  function exposureTotalCell(col: SortColumn) {
    switch (col) {
      case "underlying":
        return <td key={col} className="py-2 pr-4">TOTAL</td>;
      case "spot":
        return (
          <td
            key={col}
            className={
              "py-2 pr-4 text-right tabular-nums " + posNegClass(tableRows.reduce((s, r) => s + r.spotMarketValue, 0))
            }
          >
            {usd2Masked(tableRows.reduce((s, r) => s + r.spotMarketValue, 0), privacy.masked)}
          </td>
        );
      case "synthetic":
        return (
          <td
            key={col}
            className={
              "py-2 pr-4 text-right tabular-nums " +
              posNegClass(tableRows.reduce((s, r) => s + r.syntheticMarketValue, 0))
            }
          >
            {usd2Masked(tableRows.reduce((s, r) => s + r.syntheticMarketValue, 0), privacy.masked)}
          </td>
        );
      case "optionsLiquidating":
        return (
          <td
            key={col}
            className={
              "py-2 pr-4 text-right tabular-nums " +
              posNegClass(tableRows.reduce((s, r) => s + r.optionsMarkMarketValue, 0))
            }
          >
            {usd2Masked(tableRows.reduce((s, r) => s + r.optionsMarkMarketValue, 0), privacy.masked)}
          </td>
        );
      case "netLiquidating":
        return (
          <td
            key={col}
            className={
              "py-2 pr-4 text-right tabular-nums " +
              posNegClass(tableRows.reduce((s, r) => s + netLiquidatingMv(r), 0))
            }
          >
            {usd2Masked(tableRows.reduce((s, r) => s + netLiquidatingMv(r), 0), privacy.masked)}
          </td>
        );
      case "net":
        return (
          <td
            key={col}
            className={
              "py-2 pr-4 text-right tabular-nums " +
              posNegClass(tableRows.reduce((s, r) => s + r.spotMarketValue + r.syntheticMarketValue, 0))
            }
          >
            {usd2Masked(tableRows.reduce((s, r) => s + r.spotMarketValue + r.syntheticMarketValue, 0), privacy.masked)}
          </td>
        );
      case "syntheticShares":
        return (
          <td
            key={col}
            className={
              "py-2 pr-4 text-right tabular-nums " +
              posNegClass(tableRows.reduce((s, r) => s + (Number.isFinite(r.syntheticShares) ? r.syntheticShares : 0), 0))
            }
          >
            {tableRows
              .reduce((s, r) => s + (Number.isFinite(r.syntheticShares) ? r.syntheticShares : 0), 0)
              .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </td>
        );
      case "heldShares":
        return (
          <td
            key={col}
            className={
              "py-2 pr-4 text-right tabular-nums " + posNegClass(tableRows.reduce((s, r) => s + (r.heldShares ?? 0), 0))
            }
          >
            {tableRows
              .reduce((s, r) => s + (r.heldShares ?? 0), 0)
              .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </td>
        );
      case "netShares":
        return (
          <td
            key={col}
            className={
              "py-2 pr-4 text-right tabular-nums " +
              posNegClass(tableRows.reduce((s, r) => s + (r.heldShares ?? 0) + (r.syntheticShares ?? 0), 0))
            }
          >
            {tableRows
              .reduce((s, r) => s + (r.heldShares ?? 0) + (r.syntheticShares ?? 0), 0)
              .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </td>
        );
      case "pct":
        return <td key={col} className="py-2 pr-4 text-right tabular-nums">100.00%</td>;
      default: {
        const _exhaustive: never = col;
        return _exhaustive;
      }
    }
  }

  return (
    <div className={PAGE_FRAME}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            <EditablePageHeading pageId="allocation" defaultTitle="Allocation" />
          </h1>
          <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            Exposure by underlying with Spot, Synthetic, or Net (Δ) weights. Sector, market-cap, and geography mix sit in Held weights. Guardrails cover single-name caps, cash floor, and new-money routing.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/connections"
            className="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-sm hover:bg-zinc-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5"
          >
            Connections
          </Link>
        </div>
      </div>

      <DraggableTileLayout
        storageKey="fh.allocation.tiles.v2"
        defaultOrder={["exposure-table", "weighting", "held-weights", "guardrails", "asset-class", "by-account"]}
        tiles={{
          "exposure-table": {
            title: "Exposure by underlying",
            children: (
              <>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Table, pie, and bar charts follow the selected scope (All, Brokerage, Retirement, or 529). Each holding shows a tax-bucket badge.
        </p>
        {error ? (
          <div className="rounded-xl bg-red-50 p-3 text-sm text-red-900 dark:bg-red-950/30 dark:text-red-200">
            {error}
          </div>
        ) : null}

        {showSyntheticZeroHint ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900/40 dark:bg-amber-950/25 dark:text-amber-100">
            Delta-weighted synthetic exposure is <span className="font-semibold">$0</span> on the latest holdings snapshot (option contract marks are present). Open{" "}
            <Link href="/connections" className="font-medium underline underline-offset-2">
              Connections
            </Link>{" "}
            and use <span className="font-medium">Refresh option quotes &amp; greeks</span>, or reload this page after the next Schwab sync — greeks are carried forward automatically when possible.
          </div>
        ) : null}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-300 text-left text-zinc-600 dark:border-white/20 dark:text-zinc-400">
                <th
                  scope="col"
                  className="w-10 py-2 pr-2 text-right font-medium tabular-nums"
                  title="Rank by current sort (1 = top row)"
                >
                  #
                </th>
                {exposureColumnOrder.map((col) => exposureHeaderCell(col))}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((r, idx) => (
                <tr key={r.underlyingSymbol} className="border-b border-zinc-200 dark:border-white/20">
                  <td className="py-2 pr-2 text-right tabular-nums text-zinc-500 dark:text-zinc-400">{idx + 1}</td>
                  {exposureColumnOrder.map((col) => exposureDataCell(col, r))}
                </tr>
              ))}
              {rows.length ? (
                <tr className="border-t border-zinc-300 bg-zinc-50/60 font-semibold text-zinc-900 dark:border-white/20 dark:bg-white/5 dark:text-zinc-100">
                  <td className="py-2 pr-2" />
                  {exposureColumnOrder.map((col) => exposureTotalCell(col))}
                </tr>
              ) : null}
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={exposureColumnOrder.length + 1} className="py-6 text-center text-zinc-600 dark:text-zinc-400">
                    No data yet. Connect Schwab and run a sync.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
              </>
            ),
          },
          weighting: {
            title: "Weighting (pie & bars)",
            bodyClassName: "p-4 sm:p-6",
            children: (
              <>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Color-coded by symbol. Default weights are Net (Δ). Scope applies to the exposure table and the charts.
        </p>

        <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl border border-zinc-400 bg-zinc-950 p-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: "net", label: "All" },
                { key: "brokerage", label: "Brokerage" },
                { key: "retirement", label: "Retirement" },
                { key: "529", label: "529" },
              ] as const
            ).map((v) => (
              <button
                key={v.key}
                type="button"
                onClick={() => setPieView(v.key)}
                className={
                  "rounded-md px-2.5 py-1.5 text-xs font-semibold " +
                  (pieView === v.key
                    ? "bg-zinc-100 text-zinc-950"
                    : "border border-zinc-400 bg-zinc-900 text-zinc-100 hover:bg-zinc-800")
                }
              >
                {v.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["net", "spot", "synthetic"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPieMetric(m)}
                className={
                  "rounded-md px-2.5 py-1.5 text-xs font-semibold " +
                  (pieMetric === m
                    ? "bg-zinc-100 text-zinc-950"
                    : "border border-zinc-400 bg-zinc-900 text-zinc-100 hover:bg-zinc-800")
                }
              >
                {m === "net" ? "Net (Δ)" : PIE_METRIC_LABEL[m]}
              </button>
            ))}
          </div>
          {pieMetric !== "spot" ? (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSyntheticChartBasis("delta")}
                className={
                  "rounded-md px-2.5 py-1.5 text-xs font-semibold " +
                  (syntheticChartBasis === "delta"
                    ? "bg-zinc-100 text-zinc-950"
                    : "border border-zinc-400 bg-zinc-900 text-zinc-100 hover:bg-zinc-800")
                }
              >
                Δ proxy
              </button>
              <button
                type="button"
                onClick={() => setSyntheticChartBasis("mark")}
                className={
                  "rounded-md px-2.5 py-1.5 text-xs font-semibold " +
                  (syntheticChartBasis === "mark"
                    ? "bg-zinc-100 text-zinc-950"
                    : "border border-zinc-400 bg-zinc-900 text-zinc-100 hover:bg-zinc-800")
                }
              >
                Mark (contracts)
              </button>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3 lg:min-h-[min(28rem,58vh)] lg:flex-row lg:gap-4">

          <div className="flex min-h-[min(22rem,48vh)] w-full min-w-0 flex-1 flex-col overflow-visible rounded-xl border border-zinc-200 bg-white p-2 shadow-sm dark:border-white/15 dark:bg-zinc-950 sm:p-3 lg:min-h-0">
            <FinancePiePanel
              layout="split"
              title={`${
                pieView === "net"
                  ? "All accounts"
                  : pieView === "retirement"
                    ? "Retirement"
                    : pieView === "529"
                      ? "529"
                      : "Brokerage"
              } · ${pieMetricChartSubtitle(pieMetric)}`}
              symbolColorMap={chartSymbolColors}
              emptyMessage={
                pieMetric === "synthetic" && Math.abs(chartScopedMetricTotal) < 1e-9
                  ? syntheticChartBasis === "mark"
                    ? "No options liquidating value to chart (all slices ≤ $0). Values come from option contract marks on your positions after sync."
                    : "No synthetic market value to chart (all slices ≤ $0). Refresh option greeks on Connections if you hold options — deltas must be loaded for synthetic MV."
                  : undefined
              }
              buckets={[
                {
                  label: pieView,
                  totalMarketValue: chartScopedMetricTotal,
                  byAsset: chartScopedRows.map((r) => {
                    const mv = sliceMv(r, pieMetric);
                    return {
                      key: r.underlyingSymbol.trim(),
                      marketValue: mv,
                      weight: chartScopedMetricTotal ? mv / chartScopedMetricTotal : 0,
                    };
                  }),
                },
              ]}
            />
          </div>
          <div className="flex min-h-[min(22rem,48vh)] w-full min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white p-2 shadow-sm dark:border-white/15 dark:bg-zinc-950 sm:p-3 lg:min-h-0">
            <AllocationWeightingChart
              layout="split"
              pieView={pieView}
              pieMetric={pieMetric}
              scopedRows={chartScopedRows}
              scopedMetricTotal={chartScopedMetricTotal}
              syntheticChartBasis={syntheticChartBasis}
              symbolColorMap={chartSymbolColors}
            />
          </div>
        </div>
              </>
            ),
          },
          "held-weights": {
            title: "Held weights",
            children: <HeldWeights />,
          },
          guardrails: {
            title: "Guardrails & Cash-Flow Deployment",
            children: <GuardrailsCashFlowPanel />,
          },
          "asset-class": {
            title: "By asset class",
            children: (
              <>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-300 text-left text-zinc-600 dark:border-white/20 dark:text-zinc-400">
                <SortTh
                  col="key"
                  label="Class"
                  sortColumn={classSortColumn}
                  sortAsc={classSortAsc}
                  onToggle={toggleClassSort}
                  className="py-2 pr-4 font-medium"
                />
                <SortTh
                  col="mv"
                  label="Market value"
                  sortColumn={classSortColumn}
                  sortAsc={classSortAsc}
                  onToggle={toggleClassSort}
                  className="py-2 pr-4 text-right font-medium"
                />
                <SortTh
                  col="weight"
                  label="Weight"
                  sortColumn={classSortColumn}
                  sortAsc={classSortAsc}
                  onToggle={toggleClassSort}
                  className="py-2 pr-4 text-right font-medium"
                />
              </tr>
            </thead>
            <tbody>
              {sortedAssetClass.map((b) => (
                <tr key={b.key} className="border-b border-zinc-200 dark:border-white/20">
                  <td className="py-2 pr-4 font-medium">{b.key}</td>
                  <td className={"py-2 pr-4 text-right tabular-nums " + posNegClass(b.marketValue)}>
                    {usd2Masked(b.marketValue, privacy.masked)}
                  </td>
                  <td className="py-2 pr-4 text-right tabular-nums">{PCT2.format(b.weight * 100)}%</td>
                </tr>
              ))}
              {assetClass.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-zinc-600 dark:text-zinc-400">
                    No allocation data yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
              </>
            ),
          },
          "by-account": {
            title: "By account",
            children: (
              <>
        <div className="grid gap-4">
          {accounts.map((a) => (
            <details
              key={a.accountId}
              className="rounded-xl border border-zinc-300 p-4 open:bg-zinc-50 dark:border-white/20 dark:open:bg-black/30"
            >
              <summary className="cursor-pointer list-none">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-semibold">{a.accountName}</div>
                  <div className={"text-sm text-zinc-600 dark:text-zinc-400 " + posNegClass(a.totalMarketValue)}>
                    {usd2Masked(a.totalMarketValue, privacy.masked)}
                  </div>
                </div>
              </summary>
              <div className="mt-3 overflow-x-auto">
                <AccountAssetClassTable rows={a.byAssetClass} masked={privacy.masked} />
              </div>
              <AccountPositionsForAllocation accountId={a.accountId} />
            </details>
          ))}
          {accounts.length === 0 ? (
            <div className="text-sm text-zinc-600 dark:text-zinc-400">No accounts yet.</div>
          ) : null}
        </div>
              </>
            ),
          },
        }}
      />
    </div>
  );
}

