import type Database from "better-sqlite3";

import { getDb } from "@/lib/db";
import { latestSnapshotIds } from "@/lib/holdings/latestSnapshots";
import { normalizeOptionUnderlying } from "@/lib/options/optionUnderlying";

function normSym(s: string | null | undefined): string {
  return (s ?? "").trim().toUpperCase();
}

function tableExists(db: Database.Database, name: string): boolean {
  return Boolean(db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1`).get(name));
}

/** Watchlist symbols from the app `watchlists` / `watchlist_items` tables. */
export function listAppWatchlistSymbols(db: Database.Database = getDb()): string[] {
  if (!tableExists(db, "watchlist_items")) return [];
  const rows = db.prepare(`SELECT DISTINCT UPPER(TRIM(symbol)) AS sym FROM watchlist_items`).all() as Array<{
    sym: string | null;
  }>;
  return rows.map((row) => normSym(row.sym)).filter(Boolean);
}

/**
 * Household earnings universe:
 * latest snapshot **per account** (including manual accounts such as a 529),
 * equities plus option underlyings, plus app watchlists and the optional env overlay.
 */
export function getEarningsSymbolUniverse(limit = 80, db: Database.Database = getDb()): string[] {
  const snapshotIds = latestSnapshotIds(db, "all_synced", "main");
  const held = new Set<string>();
  if (snapshotIds.length > 0) {
    const rows = db
      .prepare(
        `
        SELECT
          s.security_type AS securityType,
          s.symbol AS symbol,
          us.symbol AS underlying
        FROM positions p
        JOIN securities s ON s.id = p.security_id
        LEFT JOIN securities us ON us.id = s.underlying_security_id
        WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
          AND s.security_type != 'cash'
      `,
      )
      .all({ snaps: JSON.stringify(snapshotIds) }) as Array<{
      securityType: string;
      symbol: string | null;
      underlying: string | null;
    }>;
    for (const row of rows) {
      if (row.securityType === "option") {
        const und = normSym(normalizeOptionUnderlying(row.underlying, row.symbol));
        if (und && und !== "UNKNOWN") held.add(und);
        continue;
      }
      const sym = normSym(row.symbol);
      if (sym && sym !== "CASH") held.add(sym);
    }
  }

  const merged = mergeWithEnv([...held, ...listAppWatchlistSymbols(db)]);
  return merged.slice(0, Math.max(limit, merged.length));
}

function mergeWithEnv(symbols: string[]): string[] {
  const extra = (process.env.EARNINGS_WATCHLIST ?? "")
    .split(/[,\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const set = new Set<string>([...symbols.map(normSym).filter(Boolean), ...extra]);
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}
