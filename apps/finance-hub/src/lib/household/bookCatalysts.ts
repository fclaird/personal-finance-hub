import type Database from "better-sqlite3";

import { getEarningsSymbolUniverse } from "@/lib/earnings/universe";
import { nyYmd } from "@/lib/market/usEquitySession";

export type BookCatalyst = {
  symbol: string;
  earningsDate: string;
  timeOfDay: string | null;
  daysOut: number;
};

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

/** Next 7–14 day earnings on household holdings. */
export function loadBookCatalysts(db: Database.Database, now = new Date(), horizonDays = 14): BookCatalyst[] {
  const today = nyYmd(now);
  const end = addDaysYmd(today, horizonDays);
  const universe = new Set(getEarningsSymbolUniverse(80, db).map((symbol) => symbol.toUpperCase()));
  if (universe.size === 0) return [];
  const rows = db
    .prepare(
      `
      SELECT symbol, earnings_date AS earningsDate, time_of_day AS timeOfDay
      FROM earnings_events
      WHERE earnings_date >= ? AND earnings_date <= ?
      ORDER BY earnings_date ASC, symbol ASC
    `,
    )
    .all(today, end) as Array<{ symbol: string; earningsDate: string; timeOfDay: string | null }>;

  const out: BookCatalyst[] = [];
  for (const row of rows) {
    const symbol = row.symbol.trim().toUpperCase();
    if (!universe.has(symbol)) continue;
    const daysOut = Math.round(
      (Date.parse(`${row.earningsDate}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000,
    );
    out.push({
      symbol,
      earningsDate: row.earningsDate,
      timeOfDay: row.timeOfDay,
      daysOut,
    });
  }
  return out;
}
