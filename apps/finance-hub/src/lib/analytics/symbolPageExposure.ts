import type { Row } from "@/app/components/PositionsGroupedTable";
import { shareWeightedCost, type CostLot } from "@/lib/charts/costBasis";
import { liveEquityMarkPx, type QuoteLike } from "@/lib/market/equityMarkPrice";

export type { QuoteLike };

export type SymbolPageExposure = {
  heldShares: number;
  synthShares: number;
  netShares: number;
  spotMv: number;
  synthMv: number;
  netMv: number;
  /** Implied equity mark from held stock rows (sum MV / sum qty). */
  impliedEquityPx: number | null;
};

export type SymbolPageCostBasis = {
  /** Share-weighted average purchase cost. Null when no lot has a stored basis. */
  avgCost: number | null;
  /** avgCost × shares that went into that average. */
  costBasis: number | null;
  sharesWithCost: number;
};

export type SymbolPageUnrealizedPnl = {
  dollars: number | null;
  pct: number | null;
};

function n0(v: number | null | undefined): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * Symbol-page exposure summary:
 * - Prefer the live equity quote (same as `/api/quotes` last) for spot and synthetic MV.
 * - Fall back to snapshot-implied price (sum stock MV / shares), then quote close.
 */
export function computeSymbolPageExposure(positions: Row[], quote: QuoteLike | null): SymbolPageExposure {
  let heldShares = 0;
  let spotMvSum = 0;
  let synthShares = 0;

  for (const r of positions) {
    if (r.securityType === "option") {
      const d = typeof r.delta === "number" && Number.isFinite(r.delta) ? r.delta : 0;
      synthShares += n0(r.quantity) * 100 * d;
      continue;
    }
    if (r.securityType === "cash") continue;
    heldShares += n0(r.quantity);
    spotMvSum += n0(r.marketValue);
  }

  const impliedEquityPx = heldShares > 0 ? spotMvSum / heldShares : null;
  const livePx = liveEquityMarkPx(quote);
  const equityPx = livePx ?? impliedEquityPx ?? quote?.close ?? 0;

  const spotMv = heldShares > 0 && equityPx > 0 ? heldShares * equityPx : spotMvSum;
  const synthMv = synthShares * equityPx;

  return {
    heldShares,
    synthShares,
    netShares: heldShares + synthShares,
    spotMv,
    synthMv,
    netMv: spotMv + synthMv,
    impliedEquityPx,
  };
}

/**
 * Household weighted cost basis for the company page.
 * Uses position `averagePrice` (purchase cost), never the snapshot mark (`impliedEquityPx`).
 */
export function computeSymbolPageCostBasis(
  positions: ReadonlyArray<Pick<Row, "symbol" | "securityType" | "quantity" | "averagePrice">>,
  symbol: string,
): SymbolPageCostBasis {
  const lots: CostLot[] = positions.map((row) => ({
    symbol: row.symbol,
    securityType: row.securityType,
    quantity: row.quantity,
    averagePrice: row.averagePrice ?? null,
  }));
  const basis = shareWeightedCost(symbol, lots);
  if (!basis) return { avgCost: null, costBasis: null, sharesWithCost: 0 };
  return {
    avgCost: basis.price,
    costBasis: basis.price * basis.shares,
    sharesWithCost: basis.shares,
  };
}

/** Unrealized gain/loss versus weighted cost, using the live last when available. */
export function computeSymbolPageUnrealizedPnl(
  last: number | null | undefined,
  cost: SymbolPageCostBasis,
  heldShares: number,
): SymbolPageUnrealizedPnl {
  if (cost.avgCost == null || last == null || !Number.isFinite(last) || !(heldShares > 0)) {
    return { dollars: null, pct: null };
  }
  const dollars = (last - cost.avgCost) * heldShares;
  const pct = cost.avgCost !== 0 ? ((last - cost.avgCost) / cost.avgCost) * 100 : null;
  return { dollars, pct };
}

/** Spot equity row price/MV at the live quote when this page already has it. */
export function symbolPageEquityRowMark(
  row: Row,
  quote: QuoteLike | null,
): { price: number | null; marketValue: number | null } {
  if (row.securityType === "option" || row.securityType === "cash") {
    return { price: row.price ?? null, marketValue: row.marketValue ?? null };
  }
  const livePx = liveEquityMarkPx(quote);
  const qty = row.quantity ?? 0;
  if (livePx != null && qty !== 0) {
    return { price: livePx, marketValue: livePx * qty };
  }
  return { price: row.price ?? null, marketValue: row.marketValue ?? null };
}
