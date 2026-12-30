import { addCalendarDaysYmd, daysBetweenYmd } from "@/lib/tax/holdingPeriod";
import type { TaxBucket } from "@/lib/tax/taxScope";

export const WASH_SALE_WINDOW_DAYS = 30;

export type WashSaleLotEvent = {
  accountId: string;
  accountLabel: string;
  taxBucket: TaxBucket;
  symbol: string;
  tradeDate: string;
  /** Positive for a purchase / opening long. */
  quantity: number;
};

export type WashSaleCandidate = {
  id: string;
  accountId: string;
  taxBucket: TaxBucket;
  symbol: string | null;
  tradeDate: string;
  realizedDollars: number | null;
};

export type WashSaleFlag = {
  tradeId: string;
  symbol: string;
  saleDate: string;
  replacementDate: string;
  replacementAccountId: string;
  replacementAccountLabel: string;
  iraRepurchase: boolean;
};

function normSymbol(symbol: string | null | undefined): string {
  return (symbol ?? "").trim().toUpperCase();
}

/**
 * Flag taxable realized losses that have a substantially identical purchase
 * within 30 days before or after the sale, including IRA / 529 replacements.
 */
export function flagWashSales(losses: WashSaleCandidate[], purchases: WashSaleLotEvent[]): WashSaleFlag[] {
  const flags: WashSaleFlag[] = [];
  const buysBySymbol = new Map<string, WashSaleLotEvent[]>();
  for (const buy of purchases) {
    const symbol = normSymbol(buy.symbol);
    if (!symbol || !(buy.quantity > 0)) continue;
    const list = buysBySymbol.get(symbol) ?? [];
    list.push(buy);
    buysBySymbol.set(symbol, list);
  }
  for (const loss of losses) {
    if (loss.taxBucket !== "taxable") continue;
    if (loss.realizedDollars == null || !(loss.realizedDollars < 0)) continue;
    const symbol = normSymbol(loss.symbol);
    if (!symbol) continue;
    const windowStart = addCalendarDaysYmd(loss.tradeDate, -WASH_SALE_WINDOW_DAYS);
    const windowEnd = addCalendarDaysYmd(loss.tradeDate, WASH_SALE_WINDOW_DAYS);
    if (!windowStart || !windowEnd) continue;

    let best: WashSaleLotEvent | null = null;
    for (const buy of buysBySymbol.get(symbol) ?? []) {
      if (!(buy.quantity > 0)) continue;
      if (buy.tradeDate < windowStart || buy.tradeDate > windowEnd) continue;
      // Same-day sale of the same lot is not a replacement purchase.
      if (buy.accountId === loss.accountId && buy.tradeDate === loss.tradeDate && buy.quantity < 0) continue;
      if (!best || buy.tradeDate < best.tradeDate) best = buy;
    }
    if (!best) continue;
    flags.push({
      tradeId: loss.id,
      symbol,
      saleDate: loss.tradeDate,
      replacementDate: best.tradeDate,
      replacementAccountId: best.accountId,
      replacementAccountLabel: best.accountLabel,
      iraRepurchase: best.taxBucket === "tax_sheltered",
    });
  }
  return flags;
}

export function washSaleWindowContains(saleYmd: string, buyYmd: string): boolean {
  const delta = daysBetweenYmd(saleYmd, buyYmd);
  if (delta == null) return false;
  return Math.abs(delta) <= WASH_SALE_WINDOW_DAYS;
}
