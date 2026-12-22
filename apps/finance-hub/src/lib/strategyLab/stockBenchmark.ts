/**
 * Straight-stock benchmark for Strategy Lab.
 * 100% stock puts the same deployed dollars into shares of the underlying.
 * 100 shares is a fixed share-count reference, independent of those dollars.
 */

import { formatNum, formatUsd2 } from "@/lib/format";
import { hasSharesAndOptions, stockEntryCostOf } from "@/lib/strategyLab/chartDisplay";
import type { Basis, LabEvaluation, MatchedBasis, PricedStructure, StructureEval } from "@/lib/strategyLab/lab";

export type StockBenchmarkBasis = "capital" | "hundred";

export type StockBenchmarkView = {
  readonly basis: StockBenchmarkBasis;
  readonly capital: number;
  readonly shares: number;
  readonly optionsOnly: boolean;
  readonly label: string;
};

export type StockCapitalInput = {
  readonly basis: Basis;
  readonly match: MatchedBasis | null;
  readonly spot: number;
  readonly structures: readonly StructureEval[];
};

/** P&L of putting `capital` dollars into the underlying at entry spot `entrySpot`. */
export function straightStockPnl(spot: number, entrySpot: number, capital: number): number {
  if (!(entrySpot > 0) || !Number.isFinite(spot) || !Number.isFinite(capital)) return 0;
  return ((spot - entrySpot) / entrySpot) * capital;
}

/** P&L of a fixed 100-share long at entry spot. */
export function hundredShareStockPnl(spot: number, entrySpot: number): number {
  if (!Number.isFinite(spot) || !Number.isFinite(entrySpot)) return 0;
  return (spot - entrySpot) * 100;
}

/** Strategy P&L minus the straight-stock P&L at the same spot. */
export function dollarEdgeVsStock(strategyPnl: number, stockPnl: number): number {
  return strategyPnl - stockPnl;
}

export function formatStockEdge(edge: number, masked: boolean): string {
  if (masked) return "XXXXX vs stock";
  if (!Number.isFinite(edge)) return "— vs stock";
  const body = formatUsd2(Math.abs(edge));
  if (edge > 0) return `+${body} vs stock`;
  if (edge < 0) return `-${body} vs stock`;
  return `${formatUsd2(0)} vs stock`;
}

function deployedRows(structures: readonly StructureEval[]): { id: string; invested: number }[] {
  const rows: { id: string; invested: number }[] = [];
  for (const row of structures) {
    if (row.status !== "priced" || row.sizing.status === "needsCapitalOverride") continue;
    if (row.sizing.invested > 0) rows.push({ id: row.spec.id, invested: row.sizing.invested });
  }
  return rows;
}

/**
 * Dollars the 100% stock line represents.
 * equalCapital uses the typed capital. matchExpensive uses the matched package.
 * perPackage uses the focused structure's invested dollars, then the first sized structure.
 * Falls back to 100 shares only when no structure has a positive deployed amount.
 */
export function straightStockCapital(input: StockCapitalInput, focusStructureId?: string | null): number {
  if (input.basis.kind === "equalCapital") return input.basis.capital;
  if (input.basis.kind === "matchExpensive" && input.match != null && input.match.capital > 0) return input.match.capital;
  const rows = deployedRows(input.structures);
  if (focusStructureId) {
    const focused = rows.find((row) => row.id === focusStructureId);
    if (focused) return focused.invested;
  }
  if (rows[0]) return rows[0].invested;
  return input.spot * 100;
}

/**
 * Options-only waterfall plots option P&L, so the stock line is sized to the options capital
 * (invested dollars minus the share entry cost), not the shares sitting beside those options.
 */
export function optionsOnlyBenchmarkCapital(row: PricedStructure, markSpot: number): number {
  if (row.sizing.status === "needsCapitalOverride") return 0;
  const invested = row.sizing.invested;
  if (!hasSharesAndOptions(row)) return invested > 0 ? invested : 0;
  const stockCost = stockEntryCostOf(row.spec.legs, markSpot) * row.sizing.packages;
  const options = invested - stockCost;
  if (options > 0) return options;
  if (options < 0) return Math.abs(options);
  return invested > 0 ? invested : 0;
}

function pricedById(evaluation: LabEvaluation, id: string | null | undefined): PricedStructure | null {
  if (!id) return null;
  const row = evaluation.structures.find((item) => item.status === "priced" && item.spec.id === id);
  return row && row.status === "priced" ? row : null;
}

export function chartStockCapital(
  evaluation: LabEvaluation,
  opts: {
    readonly focusStructureId?: string | null;
    readonly optionsOnly?: boolean;
  } = {},
): { capital: number; optionsOnly: boolean } {
  const focusId = opts.focusStructureId ?? null;
  if (opts.optionsOnly) {
    const row =
      pricedById(evaluation, focusId) ??
      evaluation.structures.find((item): item is PricedStructure => item.status === "priced" && item.sizing.status !== "needsCapitalOverride") ??
      null;
    if (row) {
      const capital = optionsOnlyBenchmarkCapital(row, evaluation.spot);
      if (capital > 0) return { capital, optionsOnly: hasSharesAndOptions(row) };
    }
  }
  return { capital: straightStockCapital(evaluation, focusId), optionsOnly: false };
}

function moneyLabel(amount: number): string {
  const rounded = Math.round(amount);
  if (Math.abs(amount - rounded) < 0.005) {
    return `$${rounded.toLocaleString("en-US")}`;
  }
  return formatUsd2(amount);
}

function shareLabel(shares: number): string {
  const digits = Math.abs(shares - Math.round(shares)) < 0.05 ? 0 : 1;
  return `${formatNum(shares, digits)} sh`;
}

export function stockBenchmarkLabel(view: Pick<StockBenchmarkView, "basis" | "capital" | "shares" | "optionsOnly">): string {
  const size = `${moneyLabel(view.capital)} · ${shareLabel(view.shares)}`;
  if (view.basis === "hundred") return `100 shares (${size})`;
  if (view.optionsOnly) return `100% stock on options capital (${size})`;
  return `100% stock (${size})`;
}

export function stockBenchmarkView(
  evaluation: LabEvaluation,
  opts: {
    readonly basis: StockBenchmarkBasis;
    readonly focusStructureId?: string | null;
    readonly optionsOnly?: boolean;
  },
): StockBenchmarkView {
  if (opts.basis === "hundred") {
    const capital = evaluation.spot * 100;
    const view = { basis: "hundred" as const, capital, shares: 100, optionsOnly: false };
    return { ...view, label: stockBenchmarkLabel(view) };
  }
  const sized = chartStockCapital(evaluation, opts);
  const shares = evaluation.spot > 0 ? sized.capital / evaluation.spot : 0;
  const view = { basis: "capital" as const, capital: sized.capital, shares, optionsOnly: sized.optionsOnly };
  return { ...view, label: stockBenchmarkLabel(view) };
}

export function plottedStockPnl(
  spot: number,
  evaluation: Pick<LabEvaluation, "spot">,
  view: Pick<StockBenchmarkView, "basis" | "capital">,
): number {
  if (view.basis === "hundred") return hundredShareStockPnl(spot, evaluation.spot);
  return straightStockPnl(spot, evaluation.spot, view.capital);
}
