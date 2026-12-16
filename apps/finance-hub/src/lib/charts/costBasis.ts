import { CANDLE_UP } from "@/lib/charts/palette";

/** Long-candle green. Same family as an up bar and a long strike. */
export const COST_BASIS_COLOR = CANDLE_UP;

export type CostLot = {
  symbol: string;
  /** `equity` and `fund` (ETFs included) count. Options, cash, and anything else do not. */
  securityType?: string | null;
  quantity: number;
  /** Per-share cost. Null when the lot has no stored basis. */
  averagePrice: number | null;
};

export type StockCostBasis = {
  /** Share-weighted average of lots that have a cost. */
  price: number;
  /** Shares that went into that average. */
  shares: number;
};

export function chartSymbolKey(raw: string | null | undefined): string {
  return (raw ?? "").trim().toUpperCase().replace(/\./g, "-");
}

function isStockOrEtf(securityType: string | null | undefined): boolean {
  const type = (securityType ?? "").trim().toLowerCase();
  return type === "equity" || type === "fund";
}

/**
 * Share-weighted average cost for one ticker across every account.
 * Cost of a lot is average price times shares. Lots with no cost are left out
 * of both the cash and the share total. A net short, or no remaining shares, draws nothing.
 */
export function shareWeightedCost(symbol: string, lots: readonly CostLot[]): StockCostBasis | null {
  const target = chartSymbolKey(symbol);
  if (!target) return null;
  let netShares = 0;
  let sawStock = false;
  let shares = 0;
  let cash = 0;
  for (const lot of lots) {
    if (chartSymbolKey(lot.symbol) !== target) continue;
    if (!isStockOrEtf(lot.securityType)) continue;
    if (!Number.isFinite(lot.quantity) || lot.quantity === 0) continue;
    sawStock = true;
    netShares += lot.quantity;
    if (!(lot.quantity > 0)) continue;
    if (lot.averagePrice == null || !Number.isFinite(lot.averagePrice) || !(lot.averagePrice > 0)) continue;
    shares += lot.quantity;
    cash += lot.averagePrice * lot.quantity;
  }
  if (!sawStock || !(netShares > 0) || !(shares > 0)) return null;
  return { price: cash / shares, shares };
}

export function formatShareCount(shares: number): string {
  const rounded = Math.round(shares * 10000) / 10000;
  return String(rounded);
}

/** Axis title. Up arrow matches the long-strike marker. */
export function costBasisLabel(basis: StockCostBasis): string {
  return `↑ Avg ${basis.price.toFixed(2)} · ${formatShareCount(basis.shares)} sh`;
}
