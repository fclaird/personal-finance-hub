import type Database from "better-sqlite3";

import type { EnrichedHoldingRow } from "./enrichedHoldings";

/** True when symbol has stored dividend history or positive yield estimates. */
export function symbolIsDividendProducer(db: Database.Database, symbol: string): boolean {
  const sym = symbol.trim().toUpperCase();
  if (!sym) return false;

  const pay = db.prepare(`SELECT 1 FROM symbol_dividend_payments WHERE symbol = ? LIMIT 1`).get(sym);
  if (pay) return true;

  const monthly = db
    .prepare(`SELECT 1 FROM symbol_monthly_market WHERE symbol = ? AND dividend_per_share > 0 LIMIT 1`)
    .get(sym);
  if (monthly) return true;

  const snap = db
    .prepare(
      `
      SELECT div_yield AS divYield, annual_div_est AS annualDivEst
      FROM dividend_model_symbol_fundamentals_snap
      WHERE symbol = ?
      ORDER BY captured_at DESC
      LIMIT 1
    `,
    )
    .get(sym) as { divYield: number | null; annualDivEst: number | null } | undefined;

  if (snap?.divYield != null && Number.isFinite(snap.divYield) && snap.divYield > 0) return true;
  if (snap?.annualDivEst != null && Number.isFinite(snap.annualDivEst) && snap.annualDivEst > 0) return true;

  return false;
}

const PRODUCER_SYMBOL_CHUNK = 200;

function chunkSymbols(symbols: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < symbols.length; i += PRODUCER_SYMBOL_CHUNK) {
    out.push(symbols.slice(i, i + PRODUCER_SYMBOL_CHUNK));
  }
  return out;
}

/**
 * Symbols that qualify as dividend producers, in one pass per table.
 * Matches symbolIsDividendProducer plus the latest stored TTM yield the book
 * enrichment uses when a fundamentals snap has no yield.
 */
export function dividendProducerSymbols(db: Database.Database, symbols: string[]): Set<string> {
  const uniq = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  const out = new Set<string>();
  if (uniq.length === 0) return out;

  for (const group of chunkSymbols(uniq)) {
    const ph = group.map(() => "?").join(",");
    const pays = db
      .prepare(`SELECT DISTINCT symbol AS symbol FROM symbol_dividend_payments WHERE symbol IN (${ph})`)
      .all(...group) as Array<{ symbol: string }>;
    for (const row of pays) out.add(row.symbol.toUpperCase());

    const monthly = db
      .prepare(
        `
        SELECT DISTINCT symbol AS symbol
        FROM symbol_monthly_market
        WHERE symbol IN (${ph}) AND dividend_per_share > 0
      `,
      )
      .all(...group) as Array<{ symbol: string }>;
    for (const row of monthly) out.add(row.symbol.toUpperCase());

    const yields = db
      .prepare(
        `
        SELECT m.symbol AS symbol, m.annualized_yield_pct AS y
        FROM symbol_monthly_market m
        JOIN (
          SELECT symbol, MAX(month_end) AS monthEnd
          FROM symbol_monthly_market
          WHERE symbol IN (${ph}) AND annualized_yield_pct IS NOT NULL
          GROUP BY symbol
        ) latest ON latest.symbol = m.symbol AND latest.monthEnd = m.month_end
        WHERE m.annualized_yield_pct > 0
      `,
      )
      .all(...group) as Array<{ symbol: string }>;
    for (const row of yields) out.add(row.symbol.toUpperCase());

    const snaps = db
      .prepare(
        `
        SELECT s.symbol AS symbol, s.div_yield AS divYield, s.annual_div_est AS annualDivEst
        FROM dividend_model_symbol_fundamentals_snap s
        JOIN (
          SELECT symbol, MAX(captured_at) AS capturedAt
          FROM dividend_model_symbol_fundamentals_snap
          WHERE symbol IN (${ph})
          GROUP BY symbol
        ) latest ON latest.symbol = s.symbol AND latest.capturedAt = s.captured_at
      `,
      )
      .all(...group) as Array<{ symbol: string; divYield: number | null; annualDivEst: number | null }>;
    for (const row of snaps) {
      const yieldOk = row.divYield != null && Number.isFinite(row.divYield) && row.divYield > 0;
      const annualOk = row.annualDivEst != null && Number.isFinite(row.annualDivEst) && row.annualDivEst > 0;
      if (yieldOk || annualOk) out.add(row.symbol.toUpperCase());
    }
  }
  return out;
}

export function holdingRowIsDividendProducer(db: Database.Database, row: EnrichedHoldingRow): boolean {
  if (row.divYield != null && Number.isFinite(row.divYield) && row.divYield > 0) return true;
  if (row.annualDivEst != null && Number.isFinite(row.annualDivEst) && row.annualDivEst > 0) return true;
  return symbolIsDividendProducer(db, row.symbol);
}

export function filterDividendProducingHoldings(
  db: Database.Database,
  rows: EnrichedHoldingRow[],
): EnrichedHoldingRow[] {
  return rows.filter((r) => holdingRowIsDividendProducer(db, r));
}

/** Holding qualifies for the Dividends tab: positive shares and dividend-producing symbol. */
export function holdingQualifiesForDividendsTab(
  db: Database.Database,
  symbol: string,
  shares: number | null,
  enriched?: Pick<EnrichedHoldingRow, "divYield" | "annualDivEst">,
): boolean {
  if (shares == null || !Number.isFinite(shares) || shares <= 0) return false;
  if (enriched) {
    if (enriched.divYield != null && Number.isFinite(enriched.divYield) && enriched.divYield > 0) return true;
    if (enriched.annualDivEst != null && Number.isFinite(enriched.annualDivEst) && enriched.annualDivEst > 0) return true;
  }
  return symbolIsDividendProducer(db, symbol);
}

export function countDividendHoldingsInPortfolio(db: Database.Database, portfolioId: string): number {
  const holdings = db
    .prepare(`SELECT symbol, shares FROM dividend_model_holdings WHERE portfolio_id = ?`)
    .all(portfolioId) as Array<{ symbol: string; shares: number | null }>;

  let n = 0;
  for (const h of holdings) {
    if (holdingQualifiesForDividendsTab(db, h.symbol, h.shares)) n += 1;
  }
  return n;
}
