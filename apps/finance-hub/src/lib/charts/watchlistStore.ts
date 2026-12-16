import type Database from "better-sqlite3";

export function listWatchlist(db: Database.Database): string[] {
  const rows = db.prepare(`SELECT symbol FROM chart_watchlist ORDER BY position ASC, symbol ASC`).all() as Array<{ symbol: string }>;
  return rows.map((row) => row.symbol);
}

export function addWatchlistSymbol(db: Database.Database, symbol: string): string[] {
  const next = (db.prepare(`SELECT COALESCE(MAX(position), 0) + 1 AS position FROM chart_watchlist`).get() as { position: number }).position;
  db.prepare(
    `INSERT INTO chart_watchlist (symbol, position) VALUES (?, ?)
     ON CONFLICT(symbol) DO NOTHING`,
  ).run(symbol, next);
  return listWatchlist(db);
}

export function removeWatchlistSymbol(db: Database.Database, symbol: string): string[] {
  db.prepare(`DELETE FROM chart_watchlist WHERE symbol = ?`).run(symbol);
  return listWatchlist(db);
}
