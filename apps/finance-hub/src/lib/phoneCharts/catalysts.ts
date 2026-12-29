import type Database from "better-sqlite3";

import { nyYmd } from "@/lib/market/usEquitySession";

import { phoneSymbol, type PhoneCatalyst, type PhoneSnapshot } from "@/lib/phoneCharts/protocol";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CATALYST_CAP = 16;

function addDaysYmd(ymd: string, days: number): string {
  const [year, month, day] = ymd.split("-").map(Number);
  const utc = Date.UTC(year!, month! - 1, day! + days);
  return new Date(utc).toISOString().slice(0, 10);
}

function timingOf(raw: string | null | undefined): string | undefined {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "bmo" || value === "amc" || value === "dmh") return value.toUpperCase();
  return undefined;
}

/** Held equities and option underlyings already on the phone book. Watchlist-only names stay off. */
export function phoneCatalystSymbols(snapshot: Pick<PhoneSnapshot, "book">): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const row of snapshot.book) {
    const symbol = phoneSymbol(row.symbol);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push(symbol);
  }
  return out;
}

/**
 * Next 14-day earnings for the phone book. Dates, symbols, and session timing only.
 */
export function loadPhoneCatalysts(
  db: Database.Database,
  snapshot: Pick<PhoneSnapshot, "book">,
  asOf: string,
): PhoneCatalyst[] {
  const table = db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'earnings_events'`).get();
  if (!table) return [];
  const symbols = phoneCatalystSymbols(snapshot);
  if (symbols.length === 0) return [];
  const from = Number.isFinite(Date.parse(asOf)) ? nyYmd(new Date(asOf)) : nyYmd(new Date());
  const to = addDaysYmd(from, 14);
  const placeholders = symbols.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT UPPER(TRIM(symbol)) AS symbol, earnings_date AS date, time_of_day AS timing
       FROM earnings_events
       WHERE earnings_date >= ? AND earnings_date <= ?
         AND UPPER(TRIM(symbol)) IN (${placeholders})
       ORDER BY earnings_date ASC, symbol ASC`,
    )
    .all(from, to, ...symbols) as Array<{ symbol: string; date: string; timing: string | null }>;

  const out: PhoneCatalyst[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const symbol = phoneSymbol(row.symbol);
    if (!symbol || !DATE_RE.test(row.date)) continue;
    const key = `${symbol}:${row.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const timing = timingOf(row.timing);
    out.push(timing ? { symbol, date: row.date, timing } : { symbol, date: row.date });
    if (out.length >= CATALYST_CAP) break;
  }
  return out;
}
