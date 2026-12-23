import type Database from "better-sqlite3";

import { XBRL_PARSER_VERSION, type ParsedXbrlFinancials } from "@/lib/companyOverview/secXbrlFinancials";

export const XBRL_FRESH_TTL_MS = 24 * 60 * 60 * 1000;
export const XBRL_STALE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type XbrlCacheRow = {
  cik: string;
  symbol: string;
  payload: ParsedXbrlFinancials;
  fetchedAt: string;
  expiresAt: string;
  parserVersion: number;
};

type CacheSqlRow = {
  cik: string;
  symbol: string;
  payloadJson: string;
  fetchedAt: string;
  expiresAt: string;
  parserVersion: number;
};

export function ensureSecXbrlSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sec_xbrl_financials_cache (
      cik TEXT PRIMARY KEY,
      symbol TEXT NOT NULL COLLATE NOCASE,
      payload_json TEXT NOT NULL,
      parser_version INTEGER NOT NULL DEFAULT 1,
      fetched_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sec_xbrl_financials_symbol
      ON sec_xbrl_financials_cache(symbol);
  `);
}

function parsePayload(raw: string): ParsedXbrlFinancials | null {
  try {
    const json = JSON.parse(raw) as ParsedXbrlFinancials;
    if (!json || !Array.isArray(json.annual) || !Array.isArray(json.quarterly)) return null;
    return json;
  } catch {
    return null;
  }
}

function rowFromSql(row: CacheSqlRow | undefined): XbrlCacheRow | null {
  if (!row) return null;
  const payload = parsePayload(row.payloadJson);
  if (!payload) return null;
  return {
    cik: row.cik,
    symbol: row.symbol,
    payload,
    fetchedAt: row.fetchedAt,
    expiresAt: row.expiresAt,
    parserVersion: row.parserVersion,
  };
}

/** Point lookup by CIK primary key. */
export function readXbrlCacheByCik(db: Database.Database, cik: string): XbrlCacheRow | null {
  ensureSecXbrlSchema(db);
  const row = db
    .prepare(
      `SELECT cik, symbol, payload_json AS payloadJson, fetched_at AS fetchedAt,
              expires_at AS expiresAt, parser_version AS parserVersion
       FROM sec_xbrl_financials_cache WHERE cik = ? LIMIT 1`,
    )
    .get(cik) as CacheSqlRow | undefined;
  return rowFromSql(row);
}

/** Indexed lookup by ticker when CIK is not yet known. */
export function readXbrlCacheBySymbol(db: Database.Database, symbol: string): XbrlCacheRow | null {
  ensureSecXbrlSchema(db);
  const row = db
    .prepare(
      `SELECT cik, symbol, payload_json AS payloadJson, fetched_at AS fetchedAt,
              expires_at AS expiresAt, parser_version AS parserVersion
       FROM sec_xbrl_financials_cache WHERE symbol = ? LIMIT 1`,
    )
    .get(symbol) as CacheSqlRow | undefined;
  return rowFromSql(row);
}

export function writeXbrlCache(
  db: Database.Database,
  input: {
    cik: string;
    symbol: string;
    payload: ParsedXbrlFinancials;
    fetchedAt: string;
    expiresAt: string;
  },
): void {
  ensureSecXbrlSchema(db);
  db.prepare(
    `INSERT INTO sec_xbrl_financials_cache
       (cik, symbol, payload_json, parser_version, fetched_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(cik) DO UPDATE SET
       symbol = excluded.symbol,
       payload_json = excluded.payload_json,
       parser_version = excluded.parser_version,
       fetched_at = excluded.fetched_at,
       expires_at = excluded.expires_at`,
  ).run(
    input.cik,
    input.symbol,
    JSON.stringify(input.payload),
    XBRL_PARSER_VERSION,
    input.fetchedAt,
    input.expiresAt,
  );
}

export function cacheFreshness(
  row: XbrlCacheRow,
  nowMs: number,
): "fresh" | "stale" | "expired" | "mismatch" {
  if (row.parserVersion !== XBRL_PARSER_VERSION) return "mismatch";
  const fetched = Date.parse(row.fetchedAt);
  if (!Number.isFinite(fetched)) return "expired";
  const age = nowMs - fetched;
  if (age <= XBRL_FRESH_TTL_MS) return "fresh";
  if (age <= XBRL_STALE_TTL_MS) return "stale";
  return "expired";
}
