"use client";

import { Fragment, useMemo } from "react";
import { useRouter } from "next/navigation";
import { DraggableColumnHeader, DRAGGABLE_COLUMN_HEADER_GRAB_CLASS } from "@/app/components/DraggableColumnHeader";
import { ColumnLabel } from "@/app/components/ColumnLabel";
import { SymbolLink } from "@/app/components/SymbolLink";
import { comparePageHref } from "@/lib/companyOverview/compareSymbols";
import { formatInt, formatNum, formatOptionIntExtPerShare, formatUsd2 } from "@/lib/format";
import { formatOptionSymbolDisplay } from "@/lib/formatOptionDisplay";
import { chartPageHref, symbolPageTargetFromInstrument } from "@/lib/symbolPage";
import { usePositionsColumnOrder } from "@/lib/positions/usePositionsColumnOrder";
import {
  POSITIONS_COLUMN_LABEL,
  POSITIONS_COLUMN_ORDER_STORAGE_KEY,
  POSITIONS_SORT_COLUMNS,
  type PositionsColumnId,
  type PositionsSortColumn,
} from "@/lib/positions/positionsColumnOrder";
import { optionMarginRoiForRow } from "@/lib/options/optionMarginRoiDisplay";
import { optionPositionTheta } from "@/lib/options/optionPositionTheta";
import {
  positionAnnualizedRoiPct,
  positionCostBasis,
  positionCostShare,
  positionDayPnl,
  positionMarginSecured,
  positionRoiPct,
  positionUnrealizedPnl,
  positionUnrealizedPnlPct,
  underlyingSpotPrice,
} from "@/lib/positions/positionDisplay";
import { posNegClass } from "@/lib/terminal/colors";

export type Row = {
  positionId: string;
  asOf: string;
  accountId: string;
  accountName: string;
  accountType: string;
  accountBucket?: string | null;
  symbol: string;
  securityName: string;
  securityType: string;
  underlyingSymbol: string | null;
  effectiveUnderlyingSymbol?: string | null;
  optionExpiration: string | null;
  optionRight: "C" | "P" | null;
  optionStrike: number | null;
  quantity: number;
  averagePrice?: number | null;
  contractMultiplier?: number | null;
  price: number | null;
  marketValue: number | null;
  schwabDayProfitLoss?: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  dte: number | null;
  intrinsic: number | null;
  extrinsic: number | null;
  isManual?: boolean;
  purchaseDate?: string | null;
};

function usd2Masked(v: number, masked: boolean) {
  return formatUsd2(v, { mask: masked });
}

function usd2Unmasked(v: number) {
  return formatUsd2(v, { mask: false });
}

function n0(v: number | null | undefined) {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function formatOptionSymbol(r: Row) {
  return formatOptionSymbolDisplay(r);
}

export type SortColumn = PositionsSortColumn;

export type PositionsTableColumnId = "account" | SortColumn;

const SORT_COLUMN_LABEL: Record<SortColumn, string> = {
  symbol: POSITIONS_COLUMN_LABEL.symbol,
  quantity: POSITIONS_COLUMN_LABEL.quantity,
  price: POSITIONS_COLUMN_LABEL.price,
  costShare: POSITIONS_COLUMN_LABEL.costShare,
  costBasis: POSITIONS_COLUMN_LABEL.costBasis,
  unrealizedPnl: POSITIONS_COLUMN_LABEL.unrealizedPnl,
  unrealizedPnlPct: POSITIONS_COLUMN_LABEL.unrealizedPnlPct,
  dayPnl: POSITIONS_COLUMN_LABEL.dayPnl,
  marketValue: POSITIONS_COLUMN_LABEL.marketValue,
  marginSecured: POSITIONS_COLUMN_LABEL.marginSecured,
  roi: POSITIONS_COLUMN_LABEL.roi,
  annualizedRoi: POSITIONS_COLUMN_LABEL.annualizedRoi,
  purchaseDate: POSITIONS_COLUMN_LABEL.purchaseDate,
  delta: POSITIONS_COLUMN_LABEL.delta,
  gamma: POSITIONS_COLUMN_LABEL.gamma,
  theta: POSITIONS_COLUMN_LABEL.theta,
  positionTheta: POSITIONS_COLUMN_LABEL.positionTheta,
  dte: POSITIONS_COLUMN_LABEL.dte,
  intrinsic: POSITIONS_COLUMN_LABEL.intrinsic,
  extrinsic: POSITIONS_COLUMN_LABEL.extrinsic,
};

const POSITIONS_TH_STICKY =
  "sticky top-0 z-20 whitespace-nowrap border-b border-zinc-300 bg-zinc-50 py-2 pr-6 font-medium dark:border-white/20 dark:bg-zinc-950 ";

function symbolSortKey(r: Row) {
  return r.securityType === "option" ? formatOptionSymbol(r) : r.symbol;
}

function compareNullableNumber(a: number | null, b: number | null, asc: boolean): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  const cmp = a - b;
  return asc ? cmp : -cmp;
}

function compareRows(a: Row, b: Row, col: SortColumn, asc: boolean): number {
  switch (col) {
    case "symbol":
      return symbolSortKey(a).localeCompare(symbolSortKey(b), undefined, { numeric: true, sensitivity: "base" }) * (asc ? 1 : -1);
    case "quantity": {
      const cmp = a.quantity - b.quantity;
      return asc ? cmp : -cmp;
    }
    case "price":
      return compareNullableNumber(a.price, b.price, asc);
    case "costShare":
      return compareNullableNumber(positionCostShare(a), positionCostShare(b), asc);
    case "costBasis":
      return compareNullableNumber(positionCostBasis(a), positionCostBasis(b), asc);
    case "unrealizedPnl":
      return compareNullableNumber(positionUnrealizedPnl(a), positionUnrealizedPnl(b), asc);
    case "unrealizedPnlPct":
      return compareNullableNumber(positionUnrealizedPnlPct(a), positionUnrealizedPnlPct(b), asc);
    case "dayPnl":
      return compareNullableNumber(positionDayPnl(a), positionDayPnl(b), asc);
    case "marketValue":
      return compareNullableNumber(a.marketValue, b.marketValue, asc);
    case "marginSecured":
      return compareNullableNumber(positionMarginSecured(a), positionMarginSecured(b), asc);
    case "roi":
      return compareNullableNumber(positionRoiPct(a), positionRoiPct(b), asc);
    case "annualizedRoi":
      return compareNullableNumber(positionAnnualizedRoiPct(a), positionAnnualizedRoiPct(b), asc);
    case "purchaseDate": {
      const av = a.purchaseDate ?? "";
      const bv = b.purchaseDate ?? "";
      const cmp = av.localeCompare(bv);
      return asc ? cmp : -cmp;
    }
    case "delta":
      return compareNullableNumber(a.delta, b.delta, asc);
    case "gamma":
      return compareNullableNumber(a.gamma, b.gamma, asc);
    case "theta":
      return compareNullableNumber(a.theta, b.theta, asc);
    case "positionTheta":
      return compareNullableNumber(optionPositionTheta(a), optionPositionTheta(b), asc);
    case "dte":
      return compareNullableNumber(a.dte, b.dte, asc);
    case "intrinsic":
      return compareNullableNumber(a.intrinsic, b.intrinsic, asc);
    case "extrinsic":
      return compareNullableNumber(a.extrinsic, b.extrinsic, asc);
    default:
      return 0;
  }
}

function sortPositionRows(rows: Row[], col: SortColumn, asc: boolean): Row[] {
  return [...rows].sort((a, b) => {
    const primary = compareRows(a, b, col, asc);
    if (primary !== 0) return primary;
    return a.positionId.localeCompare(b.positionId);
  });
}

export type ViewMode = "perAccount" | "allAccounts";

export type UnderlyingGroup = {
  underlying: string;
  rows: Row[];
  spotMarketValue: number;
  syntheticMarketValue: number;
  netMarketValue: number;
};

export function GroupedTable({
  accountId,
  viewMode,
  groups,
  showAccountCol,
  nick,
  sortColumn,
  sortAsc,
  toggleSort,
  collapsed,
  toggleCollapsed,
  privacyMasked,
  showManualColumns = false,
  onEditManualPosition,
  onDeleteManualPosition,
}: {
  accountId: string;
  viewMode: ViewMode;
  groups: UnderlyingGroup[];
  showAccountCol: boolean;
  nick: Map<string, string | null>;
  sortColumn: SortColumn;
  sortAsc: boolean;
  toggleSort: (col: SortColumn) => void;
  collapsed: Set<string>;
  toggleCollapsed: (accountId: string, underlying: string) => void;
  privacyMasked: boolean;
  showManualColumns?: boolean;
  onEditManualPosition?: (row: Row) => void;
  onDeleteManualPosition?: (row: Row) => void;
}) {
  const router = useRouter();

  function isCollapsed(underlying: string) {
    return collapsed.has(`${viewMode}:${accountId}:${underlying}`);
  }

  const availableColumns = useMemo((): PositionsColumnId[] => {
    const out: PositionsColumnId[] = showAccountCol ? ["account"] : [];
    for (const col of POSITIONS_SORT_COLUMNS) {
      if (col === "purchaseDate" && !showManualColumns) continue;
      out.push(col);
    }
    return out;
  }, [showAccountCol, showManualColumns]);

  const { order: columnOrder, moveColumn } = usePositionsColumnOrder(availableColumns);
  const columnStorageKey = POSITIONS_COLUMN_ORDER_STORAGE_KEY;

  const grab = " " + DRAGGABLE_COLUMN_HEADER_GRAB_CLASS;

  function headerCell(colId: PositionsColumnId) {
    if (colId === "account") {
      return (
        <DraggableColumnHeader
          key={colId}
          colId={colId}
          columnOrder={columnOrder}
          moveColumn={moveColumn}
          className={POSITIONS_TH_STICKY + "text-left text-zinc-600 dark:text-zinc-400" + grab}
        >
          <ColumnLabel tableKey={columnStorageKey} columnId="account" defaultLabel="Account" />
        </DraggableColumnHeader>
      );
    }
    const col = colId as SortColumn;
    const align = col === "symbol" ? "left" : "right";
    const thAlign = align === "right" ? "text-right" : "text-left";
    const active = sortColumn === col;
    return (
      <DraggableColumnHeader
        key={colId}
        colId={colId}
        columnOrder={columnOrder}
        moveColumn={moveColumn}
        className={POSITIONS_TH_STICKY + thAlign + grab}
        aria-sort={active ? (sortAsc ? "ascending" : "descending") : "none"}
      >
        <SortThButton
          col={col}
          tableKey={columnStorageKey}
          defaultLabel={SORT_COLUMN_LABEL[col]}
          sortColumn={sortColumn}
          sortAsc={sortAsc}
          onToggle={toggleSort}
          align={align}
        />
      </DraggableColumnHeader>
    );
  }

  function groupEmDashTd(colId: PositionsColumnId) {
    return (
      <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums text-zinc-500 dark:text-zinc-400">
        —
      </td>
    );
  }

  function groupRowCell(colId: PositionsColumnId, g: UnderlyingGroup, collapsedNow: boolean) {
    const caret = collapsedNow ? "▸" : "▾";
    switch (colId) {
      case "account":
        return <td key={colId} className="whitespace-nowrap py-2 pr-6 text-xs text-zinc-600 dark:text-zinc-400" />;
      case "symbol":
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 font-semibold">
            <span className="inline-flex items-center gap-2">
              <span className="w-4 text-zinc-500 dark:text-zinc-400">{caret}</span>
              <SymbolLink to="chart" symbol={g.underlying} className="font-semibold text-zinc-900 dark:text-zinc-100">
                {g.underlying}
              </SymbolLink>
              <a
                href={comparePageHref([g.underlying])}
                className="text-[11px] font-semibold text-cyan-700 hover:underline dark:text-cyan-300"
              >
                Compare
              </a>
            </span>
          </td>
        );
      case "quantity":
      case "price":
      case "costShare":
        return groupEmDashTd(colId);
      case "costBasis": {
        const total = g.rows.reduce((s, r) => s + (positionCostBasis(r) ?? 0), 0);
        const hasAny = g.rows.some((r) => positionCostBasis(r) != null);
        if (!hasAny) return groupEmDashTd(colId);
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums font-semibold">
            {usd2Masked(total, privacyMasked)}
          </td>
        );
      }
      case "unrealizedPnl": {
        const total = g.rows.reduce((s, r) => s + (positionUnrealizedPnl(r) ?? 0), 0);
        const hasAny = g.rows.some((r) => positionUnrealizedPnl(r) != null);
        if (!hasAny) return groupEmDashTd(colId);
        return (
          <td
            key={colId}
            className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums font-semibold " + posNegClass(total)}
          >
            {usd2Masked(total, privacyMasked)}
          </td>
        );
      }
      case "unrealizedPnlPct":
        return groupEmDashTd(colId);
      case "dayPnl": {
        const total = g.rows.reduce((s, r) => s + (positionDayPnl(r) ?? 0), 0);
        const hasAny = g.rows.some((r) => positionDayPnl(r) != null);
        if (!hasAny) return groupEmDashTd(colId);
        return (
          <td
            key={colId}
            className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums font-semibold " + posNegClass(total)}
          >
            {usd2Masked(total, privacyMasked)}
          </td>
        );
      }
      case "marketValue":
        return (
          <td
            key={colId}
            className={
              "whitespace-nowrap py-2 pr-6 text-right tabular-nums font-semibold " + posNegClass(g.netMarketValue)
            }
          >
            {usd2Masked(g.netMarketValue, privacyMasked)}
          </td>
        );
      case "purchaseDate":
        return groupEmDashTd(colId);
      case "positionTheta": {
        const total = g.rows.reduce((s, r) => s + (optionPositionTheta(r) ?? 0), 0);
        const hasAny = g.rows.some((r) => optionPositionTheta(r) != null);
        if (!hasAny) return groupEmDashTd(colId);
        return (
          <td
            key={colId}
            className={
              "whitespace-nowrap py-2 pr-6 text-right tabular-nums font-semibold " + posNegClass(total)
            }
          >
            {usd2Masked(total, privacyMasked)}
          </td>
        );
      }
      case "delta":
      case "gamma":
      case "theta":
      case "dte":
      case "intrinsic":
      case "extrinsic":
      case "marginSecured":
      case "roi":
      case "annualizedRoi":
        return groupEmDashTd(colId);
      default:
        return null;
    }
  }

  function dataRowCell(colId: PositionsColumnId, r: Row) {
    switch (colId) {
      case "account":
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-xs text-zinc-600 dark:text-zinc-400">
            {nick.get(r.accountId) ?? r.accountName}
          </td>
        );
      case "symbol":
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 font-medium">
            <span className="inline-flex items-center gap-2 pl-6">
              <SymbolLink to="chart" symbol={symbolPageTargetFromInstrument(r)} className="inline-block">
                {r.securityType === "option" ? (
                  <span className={r.quantity < 0 ? "text-red-400" : "text-emerald-400"}>{formatOptionSymbol(r)}</span>
                ) : (
                  <span>{r.symbol}</span>
                )}
              </SymbolLink>
              {r.isManual ? (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                  External
                </span>
              ) : null}
              {r.isManual && onEditManualPosition && onDeleteManualPosition ? (
                <span className="inline-flex gap-1">
                  <button
                    type="button"
                    className="rounded border border-zinc-300 px-1.5 py-0.5 text-[10px] font-medium hover:bg-zinc-100 dark:border-white/20 dark:hover:bg-white/10"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditManualPosition(r);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="rounded border border-red-300 px-1.5 py-0.5 text-[10px] font-medium text-red-700 hover:bg-red-50 dark:border-red-900/50 dark:text-red-300 dark:hover:bg-red-950/30"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteManualPosition(r);
                    }}
                  >
                    Del
                  </button>
                </span>
              ) : null}
            </span>
          </td>
        );
      case "quantity":
        return (
          <td key={colId} className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums " + posNegClass(r.quantity)}>
            {formatInt(r.quantity)}
          </td>
        );
      case "price":
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums">
            {r.price == null ? "-" : usd2Unmasked(r.price)}
          </td>
        );
      case "costShare": {
        const cost = positionCostShare(r);
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums">
            {cost == null ? "-" : usd2Unmasked(cost)}
          </td>
        );
      }
      case "costBasis": {
        const basis = positionCostBasis(r);
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums">
            {basis == null ? "-" : usd2Masked(basis, privacyMasked)}
          </td>
        );
      }
      case "unrealizedPnl": {
        const pnl = positionUnrealizedPnl(r);
        return (
          <td
            key={colId}
            className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums " + (pnl == null ? "" : posNegClass(pnl))}
          >
            {pnl == null ? "-" : usd2Masked(pnl, privacyMasked)}
          </td>
        );
      }
      case "unrealizedPnlPct": {
        const pct = positionUnrealizedPnlPct(r);
        return (
          <td
            key={colId}
            className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums " + (pct == null ? "" : posNegClass(pct))}
          >
            {pct == null ? "-" : `${formatNum(pct, 2)}%`}
          </td>
        );
      }
      case "dayPnl": {
        const day = positionDayPnl(r);
        return (
          <td
            key={colId}
            className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums " + (day == null ? "" : posNegClass(day))}
          >
            {day == null ? "-" : usd2Masked(day, privacyMasked)}
          </td>
        );
      }
      case "marketValue":
        return (
          <td
            key={colId}
            className={
              "whitespace-nowrap py-2 pr-6 text-right tabular-nums " + (r.marketValue == null ? "" : posNegClass(r.marketValue))
            }
          >
            {r.marketValue == null ? "-" : usd2Masked(r.marketValue, privacyMasked)}
          </td>
        );
      case "marginSecured": {
        const m = optionMarginRoiForRow(r);
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums text-zinc-800 dark:text-zinc-200">
            {m == null ? "—" : usd2Masked(m.marginSecured, privacyMasked)}
          </td>
        );
      }
      case "roi": {
        const m = optionMarginRoiForRow(r);
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums text-zinc-800 dark:text-zinc-200">
            {m == null ? "—" : `${formatNum(m.roiPct, 2)}%`}
          </td>
        );
      }
      case "annualizedRoi": {
        const m = optionMarginRoiForRow(r);
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums text-zinc-800 dark:text-zinc-200">
            {m == null ? "—" : `${formatNum(m.annualizedRoiPct, 2)}%`}
          </td>
        );
      }
      case "purchaseDate":
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums text-zinc-700 dark:text-zinc-300">
            {r.purchaseDate ?? "—"}
          </td>
        );
      case "delta":
        return (
          <td key={colId} className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums " + posNegClass(r.delta)}>
            {r.delta == null ? "-" : formatNum(r.delta, 3)}
          </td>
        );
      case "gamma":
        return (
          <td key={colId} className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums " + posNegClass(r.gamma)}>
            {r.gamma == null ? "-" : formatNum(r.gamma, 4)}
          </td>
        );
      case "theta":
        return (
          <td key={colId} className={"whitespace-nowrap py-2 pr-6 text-right tabular-nums " + posNegClass(r.theta)}>
            {r.theta == null ? "-" : formatNum(r.theta, 3)}
          </td>
        );
      case "positionTheta": {
        const posTheta = optionPositionTheta(r);
        return (
          <td
            key={colId}
            className={
              "whitespace-nowrap py-2 pr-6 text-right tabular-nums " +
              (posTheta == null ? "" : posNegClass(posTheta))
            }
          >
            {posTheta == null ? "-" : usd2Masked(posTheta, privacyMasked)}
          </td>
        );
      }
      case "dte":
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums">
            {r.dte == null ? "-" : formatInt(r.dte)}
          </td>
        );
      case "intrinsic":
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums text-zinc-800 dark:text-zinc-200">
            {formatOptionIntExtPerShare(r.intrinsic, r.quantity, { mask: privacyMasked, multiplier: r.contractMultiplier })}
          </td>
        );
      case "extrinsic":
        return (
          <td key={colId} className="whitespace-nowrap py-2 pr-6 text-right tabular-nums text-zinc-800 dark:text-zinc-200">
            {formatOptionIntExtPerShare(r.extrinsic, r.quantity, { mask: privacyMasked, multiplier: r.contractMultiplier })}
          </td>
        );
      default:
        return null;
    }
  }

  return (
    <div className="mt-4 max-w-full overflow-x-auto overflow-y-visible pb-2">
      <table className="w-max min-w-[1600px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-zinc-300 text-zinc-600 dark:border-white/20 dark:text-zinc-400">
            {columnOrder.map((colId) => headerCell(colId))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const collapsedNow = isCollapsed(g.underlying);
            return (
              <Fragment key={g.underlying}>
                <tr
                  className="cursor-pointer border-b border-zinc-200 bg-zinc-100/90 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/15 dark:hover:bg-white/20"
                  onClick={() => toggleCollapsed(accountId, g.underlying)}
                  title="Toggle underlying group"
                >
                  {columnOrder.map((colId) => groupRowCell(colId, g, collapsedNow))}
                </tr>

                {collapsedNow
                  ? null
                  : g.rows.map((r) => (
                      <tr
                        key={r.positionId}
                        className="cursor-pointer border-b border-zinc-200 hover:bg-zinc-50 dark:border-white/20 dark:hover:bg-white/5"
                        onClick={() => {
                          const href = chartPageHref(symbolPageTargetFromInstrument(r));
                          if (href) router.push(href);
                        }}
                      >
                        {columnOrder.map((colId) => dataRowCell(colId, r))}
                      </tr>
                    ))}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function underlyingKey(r: Row): string {
  const sym = (r.symbol ?? "").trim();
  if (r.securityType === "option")
    return (r.effectiveUnderlyingSymbol ?? r.underlyingSymbol ?? sym).trim() || sym;
  return sym;
}

function groupSortValue(g: UnderlyingGroup, col: SortColumn): string | number {
  switch (col) {
    case "symbol":
      return g.underlying;
    case "marketValue":
      return g.netMarketValue;
    case "quantity":
      return g.rows.reduce((s, r) => s + n0(r.quantity), 0);
    case "price": {
      const qty = g.rows.filter((r) => r.securityType !== "option").reduce((s, r) => s + n0(r.quantity), 0);
      return qty ? g.spotMarketValue / qty : 0;
    }
    case "costShare":
    case "costBasis":
      return g.rows.reduce((s, r) => s + (positionCostBasis(r) ?? 0), 0);
    case "unrealizedPnl":
      return g.rows.reduce((s, r) => s + (positionUnrealizedPnl(r) ?? 0), 0);
    case "unrealizedPnlPct": {
      const basis = g.rows.reduce((s, r) => s + (positionCostBasis(r) ?? 0), 0);
      const pnl = g.rows.reduce((s, r) => s + (positionUnrealizedPnl(r) ?? 0), 0);
      return basis ? (pnl / Math.abs(basis)) * 100 : 0;
    }
    case "dayPnl":
      return g.rows.reduce((s, r) => s + (positionDayPnl(r) ?? 0), 0);
    case "marginSecured":
      return g.rows.reduce((s, r) => s + (positionMarginSecured(r) ?? 0), 0);
    case "roi": {
      const vals = g.rows.map((r) => positionRoiPct(r)).filter((v): v is number => v != null);
      return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
    }
    case "annualizedRoi": {
      const vals = g.rows.map((r) => positionAnnualizedRoiPct(r)).filter((v): v is number => v != null);
      return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
    }
    case "delta":
      return g.rows.filter((r) => r.securityType === "option").reduce((s, r) => s + n0(r.delta) * n0(r.quantity), 0);
    case "gamma":
      return g.rows.filter((r) => r.securityType === "option").reduce((s, r) => s + n0(r.gamma) * n0(r.quantity), 0);
    case "theta":
      return g.rows.filter((r) => r.securityType === "option").reduce((s, r) => s + n0(r.theta) * n0(r.quantity), 0);
    case "positionTheta":
      return g.rows.reduce((s, r) => s + (optionPositionTheta(r) ?? 0), 0);
    case "dte": {
      // Prefer soonest expiry in group (min DTE).
      const ds = g.rows.map((r) => r.dte).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (ds.length === 0) return Number.POSITIVE_INFINITY;
      return Math.min(...ds);
    }
    case "intrinsic":
      return g.rows.reduce((s, r) => s + n0(r.intrinsic), 0);
    case "extrinsic":
      return g.rows.reduce((s, r) => s + n0(r.extrinsic), 0);
    default:
      return 0;
  }
}

export function computeUnderlyingGroups(
  rs: Row[],
  sortColumn: SortColumn,
  sortAsc: boolean,
  underPx: Map<string, number>,
): UnderlyingGroup[] {
  const by = new Map<string, Row[]>();
  for (const r of rs) {
    const k = underlyingKey(r) || "UNKNOWN";
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push(r);
  }

  // Spot price for synthetic MV: live quote, then mark-to-market. Never manual purchase cost.
  const spotPx = new Map<string, number>();
  for (const [u, rows] of by.entries()) {
    const px = underlyingSpotPrice({ underlying: u, rows, underPx });
    if (px != null && Number.isFinite(px) && px > 0) spotPx.set(u, px);
  }

  const out: UnderlyingGroup[] = [];
  for (const [u, rows] of by.entries()) {
    const spotMv = rows
      .filter((r) => r.securityType !== "option")
      .reduce((s, r) => s + n0(r.marketValue), 0);

    const px = spotPx.get(u) ?? 0;
    const syntheticMv = rows
      .filter((r) => r.securityType === "option")
      .reduce((s, r) => s + n0(r.quantity) * (r.contractMultiplier && r.contractMultiplier > 0 ? r.contractMultiplier : 100) * n0(r.delta) * px, 0);

    // Prefer true net from summed position market values (spot + options).
    // Fall back to synthetic proxy if option market values are missing.
    const netFromMv = rows.reduce((s, r) => s + n0(r.marketValue), 0);
    const net = netFromMv !== 0 ? netFromMv : spotMv + syntheticMv;
    out.push({
      underlying: u,
      rows: sortPositionRows(rows, sortColumn, sortAsc),
      spotMarketValue: spotMv,
      syntheticMarketValue: syntheticMv,
      netMarketValue: net,
    });
  }

  out.sort((a, b) => {
    if (sortColumn === "symbol") {
      const cmp = a.underlying.localeCompare(b.underlying, undefined, { numeric: true, sensitivity: "base" });
      return sortAsc ? cmp : -cmp;
    }
    const av = groupSortValue(a, sortColumn);
    const bv = groupSortValue(b, sortColumn);
    const an = typeof av === "number" ? av : Number.NaN;
    const bn = typeof bv === "number" ? bv : Number.NaN;
    if (Number.isFinite(an) && Number.isFinite(bn)) {
      const cmp = an - bn;
      if (cmp !== 0) return sortAsc ? cmp : -cmp;
      // Stable fallback: net MV desc then symbol.
      return Math.abs(b.netMarketValue) - Math.abs(a.netMarketValue) || a.underlying.localeCompare(b.underlying);
    }
    const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: "base" });
    if (cmp !== 0) return sortAsc ? cmp : -cmp;
    return Math.abs(b.netMarketValue) - Math.abs(a.netMarketValue) || a.underlying.localeCompare(b.underlying);
  });
  return out;
}

function SortThButton({
  col,
  tableKey,
  defaultLabel,
  sortColumn,
  sortAsc,
  onToggle,
  align = "right",
}: {
  col: SortColumn;
  tableKey: string;
  defaultLabel: string;
  sortColumn: SortColumn;
  sortAsc: boolean;
  onToggle: (col: SortColumn) => void;
  align?: "left" | "right";
}) {
  const active = sortColumn === col;
  return (
    <button
      type="button"
      onClick={() => onToggle(col)}
      title={active ? `Sorted ${sortAsc ? "ascending" : "descending"}` : `Sort by ${defaultLabel}`}
      className={
        "-mx-1 inline-flex w-full max-w-full items-center gap-1 rounded px-1 py-0.5 font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-100 " +
        (align === "right" ? "justify-end" : "justify-start")
      }
    >
      <ColumnLabel tableKey={tableKey} columnId={col} defaultLabel={defaultLabel} />
      <span className="tabular-nums text-xs opacity-70" aria-hidden>
        {active ? (sortAsc ? "▲" : "▼") : ""}
      </span>
    </button>
  );
}
