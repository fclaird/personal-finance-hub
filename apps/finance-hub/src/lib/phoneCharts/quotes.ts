import { extendedPriceFromSchwabEntry } from "@/lib/charts/extendedQuote";
import { logError } from "@/lib/log";
import { normalizeEquitySymbol } from "@/lib/market/equityMarkPrice";
import { schwabQuoteDisplayPrice } from "@/lib/market/schwabQuoteDisplay";
import { schwabQuoteObjectFromEntry } from "@/lib/schwab/quoteEntry";
import type { SchwabQuotesResponse } from "@/lib/schwab/quotesFetch";

import type { PhoneQuote } from "@/lib/phoneCharts/protocol";
import { phoneQuoteTimeIso } from "@/lib/phoneCharts/quoteTime";

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function positive(value: number | null): number | null {
  return value != null && value > 0 ? value : null;
}

function layer(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return null;
}

/** Quote layer only. Extended clocks stay on the extended layer so a stale print cannot inherit the other. */
function quoteClock(entry: unknown): Record<string, unknown> | null {
  const root = layer(entry);
  if (!root) return null;
  return layer(root.quote) ?? root;
}

/**
 * Clock of mark/last on the quote layer.
 * A mark that matches the last trade uses `quote.tradeTime`; a mark that differs uses `quote.quoteTime`.
 * Last alone uses `quote.tradeTime`. Extended clocks are not read here.
 */
function regularPriceTime(clock: Record<string, unknown> | null): string | null {
  if (!clock) return null;
  const last = positive(asNumber(clock.lastPrice));
  const mark = positive(asNumber(clock.mark));
  if (mark == null && last == null) return null;
  if (mark != null) {
    const sameTrade = last != null && Math.abs(mark - last) < 0.0005;
    return phoneQuoteTimeIso(sameTrade ? clock.tradeTime : clock.quoteTime);
  }
  return phoneQuoteTimeIso(clock.tradeTime);
}

function extendedPriceTime(entry: unknown): string | null {
  const extended = layer(layer(entry)?.extended);
  if (!extended) return null;
  const last = positive(asNumber(extended.lastPrice));
  if (last != null) return phoneQuoteTimeIso(extended.tradeTime);
  if (positive(asNumber(extended.mark)) != null) return phoneQuoteTimeIso(extended.quoteTime);
  return null;
}

export function emptyPhoneQuote(updatedAt: string): PhoneQuote {
  return {
    mark: null,
    last: null,
    close: null,
    change: null,
    changePercent: null,
    extendedPrice: null,
    priceTime: null,
    extendedPriceTime: null,
    updatedAt,
  };
}

/** Map one Schwab `/quotes` entry. `mark` prefers the mark over a stale last. */
export function phoneQuoteFromSchwabEntry(entry: unknown, updatedAt: string): PhoneQuote {
  const quote = schwabQuoteObjectFromEntry(entry);
  const rawLast = positive(quote ? asNumber(quote.lastPrice) : null);
  const markRaw = positive(quote ? asNumber(quote.mark) : null);
  const close = positive(quote ? asNumber(quote.closePrice) : null);
  const mark = markRaw ?? schwabQuoteDisplayPrice(rawLast, markRaw, close);
  const price = mark ?? rawLast;
  const change =
    (quote ? asNumber(quote.netChange ?? quote.change) : null) ??
    (price != null && close != null ? price - close : null);
  const changePercent =
    (quote ? asNumber(quote.netPercentChangeInDouble ?? quote.changePercent) : null) ??
    (change != null && close != null && close !== 0 ? change / close : null);
  return {
    mark,
    last: rawLast,
    close,
    change,
    changePercent,
    extendedPrice: extendedPriceFromSchwabEntry(entry),
    priceTime: regularPriceTime(quoteClock(entry)),
    extendedPriceTime: extendedPriceTime(entry),
    updatedAt,
  };
}

export async function fetchPhoneQuotes(
  symbols: readonly string[],
  deps: {
    now?: number;
    fetchSchwab?: (symbols: string[]) => Promise<SchwabQuotesResponse>;
    fetchYahoo?: (symbols: string[]) => Promise<Map<string, number>>;
  } = {},
): Promise<Record<string, PhoneQuote>> {
  const updatedAt = new Date(deps.now ?? Date.now()).toISOString();
  const out: Record<string, PhoneQuote> = {};
  for (const symbol of symbols) out[symbol] = emptyPhoneQuote(updatedAt);
  if (symbols.length === 0) return out;
  try {
    const fetchSchwab =
      deps.fetchSchwab ?? (await import("@/lib/schwab/quotesFetch")).fetchSchwabQuotesResponse;
    const resp = await fetchSchwab([...symbols]);
    for (const symbol of symbols) {
      out[symbol] = phoneQuoteFromSchwabEntry(resp[symbol] ?? resp[symbol.toUpperCase()], updatedAt);
    }
  } catch (error) {
    logError("phone_charts_quotes", error);
  }
  const missing = symbols.filter((symbol) => out[symbol]?.mark == null && out[symbol]?.last == null);
  if (missing.length === 0) return out;
  try {
    const fetchYahoo = deps.fetchYahoo ?? (await import("@/lib/market/yahooLatestPrice")).fetchYahooLatestPrices;
    const yahoo = await fetchYahoo(missing);
    for (const symbol of missing) {
      const nav = yahoo.get(normalizeEquitySymbol(symbol));
      if (nav == null) continue;
      const row = out[symbol] ?? emptyPhoneQuote(updatedAt);
      row.mark = nav;
      row.last = row.last ?? nav;
      row.close = row.close ?? nav;
      out[symbol] = row;
    }
  } catch (error) {
    logError("phone_charts_quotes_yahoo", error);
  }
  return out;
}
