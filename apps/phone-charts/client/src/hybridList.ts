import { changeTone, type ChangeTone, type SizeBucket } from "@/lib/charts/symbolList";
import type { PhoneBookRow, PhoneQuote, PhoneSnapshot } from "@/lib/phoneCharts/protocol";

export type HybridListRow = {
  symbol: string;
  kind: "book" | "watch";
  bucket: SizeBucket | null;
  changePct: number | null;
  tone: ChangeTone;
};

function quoteDayPct(quote: PhoneQuote | undefined): number | null {
  if (!quote) return null;
  if (quote.changePercent != null && Number.isFinite(quote.changePercent)) return quote.changePercent * 100;
  const mark = quote.mark ?? quote.last;
  if (mark != null && quote.close != null && quote.close !== 0) return ((mark / quote.close) - 1) * 100;
  return null;
}

/** Book names first, in the order given, then watchlist names that are not already in the book. */
export function hybridPhoneList(
  book: readonly PhoneBookRow[],
  watchlist: readonly string[],
  quotes: PhoneSnapshot["quotes"],
): HybridListRow[] {
  const out: HybridListRow[] = [];
  const seen = new Set<string>();
  for (const row of book) {
    const symbol = row.symbol.trim().toUpperCase();
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    const changePct = quoteDayPct(quotes?.[symbol]);
    out.push({ symbol, kind: "book", bucket: row.bucket, changePct, tone: changeTone(changePct) });
  }
  for (const raw of watchlist) {
    const symbol = raw.trim().toUpperCase();
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    const changePct = quoteDayPct(quotes?.[symbol]);
    out.push({ symbol, kind: "watch", bucket: null, changePct, tone: changeTone(changePct) });
  }
  return out;
}
