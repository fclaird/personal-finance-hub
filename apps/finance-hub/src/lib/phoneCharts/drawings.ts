import type { Drawing } from "@/lib/charts/drawings";

import type { PhoneDrawingBook } from "@/lib/phoneCharts/protocol";

export function drawingsForSymbol(book: PhoneDrawingBook | undefined, symbol: string): Drawing[] {
  if (!book) return [];
  return book[symbol.trim().toUpperCase()] ?? [];
}

/** Stable key order for the content hash. Empty symbols are dropped. Drawing order is kept. */
export function stableDrawingBook(book: PhoneDrawingBook | undefined): PhoneDrawingBook {
  const out: PhoneDrawingBook = {};
  if (!book) return out;
  for (const symbol of Object.keys(book).sort()) {
    const rows = book[symbol];
    if (!rows || rows.length === 0) continue;
    out[symbol] = rows;
  }
  return out;
}
