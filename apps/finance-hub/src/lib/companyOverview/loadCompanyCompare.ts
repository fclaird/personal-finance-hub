import { loadChartCandles } from "@/lib/charts/loadCandles";
import type { ChartCandle } from "@/lib/charts/types";
import { loadCompanyFinancials, type CompanyFinancialsPayload } from "@/lib/companyOverview/loadCompanyFinancials";
import { loadCompanyOverview } from "@/lib/companyOverview/loadOverview";
import type { PriceBar } from "@/lib/companyOverview/rangeReturns";
import type { CompanyOverviewPayload } from "@/lib/companyOverview/types";
import { getDb } from "@/lib/db";

export type CompanyCompareRow = {
  symbol: string;
  overview: CompanyOverviewPayload | null;
  financials: CompanyFinancialsPayload | null;
  bars: PriceBar[];
  error: string | null;
};

function candleDate(candle: ChartCandle): string | null {
  if (typeof candle.time === "string" && /^\d{4}-\d{2}-\d{2}/.test(candle.time)) return candle.time.slice(0, 10);
  if (typeof candle.time === "number" && Number.isFinite(candle.time)) {
    return new Date(candle.time * 1000).toISOString().slice(0, 10);
  }
  return null;
}

function barsFromCandles(candles: readonly ChartCandle[]): PriceBar[] {
  const out: PriceBar[] = [];
  for (const candle of candles) {
    const date = candleDate(candle);
    if (!date || !(candle.close > 0)) continue;
    out.push({ date, close: candle.close });
  }
  return out;
}

async function loadOne(symbol: string): Promise<CompanyCompareRow> {
  const db = getDb();
  const [overviewResult, financialsResult, candlesResult] = await Promise.allSettled([
    loadCompanyOverview(symbol),
    loadCompanyFinancials(symbol),
    loadChartCandles(db, symbol, "1d"),
  ]);
  const overview = overviewResult.status === "fulfilled" ? overviewResult.value : null;
  const financials = financialsResult.status === "fulfilled" ? financialsResult.value : null;
  const bars = candlesResult.status === "fulfilled" ? barsFromCandles(candlesResult.value.candles) : [];
  const error =
    overview || financials || bars.length > 0
      ? null
      : overviewResult.status === "rejected"
        ? overviewResult.reason instanceof Error
          ? overviewResult.reason.message
          : String(overviewResult.reason)
        : "Compare data unavailable";
  return { symbol, overview, financials, bars, error };
}

/** Parallel overview, financials, and daily closes for up to four compare tickers. Read only. */
export async function loadCompanyCompare(symbols: readonly string[]): Promise<CompanyCompareRow[]> {
  return Promise.all(symbols.map((symbol) => loadOne(symbol)));
}
