import type Database from "better-sqlite3";

import {
  VALUATION_CHECK_PARSER_VERSION,
  type ValuationCheckPayload,
} from "@/lib/companyOverview/valuationCheck";

export const VALUATION_CHECK_FRESH_TTL_MS = 24 * 60 * 60 * 1000;

export type ValuationCheckCacheRow = {
  symbol: string;
  payload: ValuationCheckPayload;
  fetchedAt: string;
  expiresAt: string;
  parserVersion: number;
};

type CacheSqlRow = {
  symbol: string;
  payloadJson: string;
  fetchedAt: string;
  expiresAt: string;
  parserVersion: number;
};

export function ensureValuationCheckSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS valuation_check_cache (
      symbol TEXT PRIMARY KEY COLLATE NOCASE,
      payload_json TEXT NOT NULL,
      parser_version INTEGER NOT NULL DEFAULT 1,
      fetched_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);
}

function parsePayload(raw: string): ValuationCheckPayload | null {
  try {
    const json = JSON.parse(raw) as ValuationCheckPayload;
    if (!json || !Array.isArray(json.sourcesChecked) || typeof json.hasWarning !== "boolean") return null;
    if (!json.recommendation || typeof json.recommendation !== "object") return null;
    if (!json.liveEnterpriseValue || typeof json.liveEnterpriseValue !== "object") return null;
    return json;
  } catch {
    return null;
  }
}

function rowFromSql(row: CacheSqlRow | undefined): ValuationCheckCacheRow | null {
  if (!row) return null;
  const payload = parsePayload(row.payloadJson);
  if (!payload) return null;
  return {
    symbol: row.symbol.toUpperCase(),
    payload,
    fetchedAt: row.fetchedAt,
    expiresAt: row.expiresAt,
    parserVersion: row.parserVersion,
  };
}

export function readValuationCheck(db: Database.Database, symbol: string): ValuationCheckCacheRow | null {
  ensureValuationCheckSchema(db);
  const row = db
    .prepare(
      `SELECT symbol, payload_json AS payloadJson, fetched_at AS fetchedAt,
              expires_at AS expiresAt, parser_version AS parserVersion
       FROM valuation_check_cache WHERE symbol = ? LIMIT 1`,
    )
    .get(symbol.trim().toUpperCase()) as CacheSqlRow | undefined;
  return rowFromSql(row);
}

export function writeValuationCheck(
  db: Database.Database,
  input: {
    symbol: string;
    payload: ValuationCheckPayload;
    fetchedAt: string;
    expiresAt: string;
  },
): void {
  ensureValuationCheckSchema(db);
  db.prepare(
    `INSERT INTO valuation_check_cache
       (symbol, payload_json, parser_version, fetched_at, expires_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(symbol) DO UPDATE SET
       payload_json = excluded.payload_json,
       parser_version = excluded.parser_version,
       fetched_at = excluded.fetched_at,
       expires_at = excluded.expires_at`,
  ).run(
    input.symbol.trim().toUpperCase(),
    JSON.stringify(input.payload),
    VALUATION_CHECK_PARSER_VERSION,
    input.fetchedAt,
    input.expiresAt,
  );
}

export function valuationCheckCacheFreshness(
  row: ValuationCheckCacheRow,
  nowMs: number,
): "fresh" | "expired" | "mismatch" {
  if (row.parserVersion !== VALUATION_CHECK_PARSER_VERSION) return "mismatch";
  const fetched = Date.parse(row.fetchedAt);
  if (!Number.isFinite(fetched)) return "expired";
  if (nowMs - fetched <= VALUATION_CHECK_FRESH_TTL_MS) return "fresh";
  return "expired";
}
