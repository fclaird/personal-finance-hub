import type Database from "better-sqlite3";

import {
  FORWARD_CONSENSUS_PARSER_VERSION,
  type ForwardConsensusSnapshot,
} from "@/lib/companyOverview/forwardConsensusParse";

export const CONSENSUS_FRESH_TTL_MS = 24 * 60 * 60 * 1000;
export const CONSENSUS_STALE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type ConsensusCacheRow = {
  symbol: string;
  payload: ForwardConsensusSnapshot;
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

export function ensureForwardConsensusSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS forward_consensus_cache (
      symbol TEXT PRIMARY KEY COLLATE NOCASE,
      payload_json TEXT NOT NULL,
      parser_version INTEGER NOT NULL DEFAULT 1,
      fetched_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);
}

function parsePayload(raw: string, symbol: string): ForwardConsensusSnapshot | null {
  try {
    const json = JSON.parse(raw) as ForwardConsensusSnapshot;
    if (!json || !Array.isArray(json.fmpAnnual) || !Array.isArray(json.yahooTrend)) return null;
    return { ...json, symbol: json.symbol || symbol };
  } catch {
    return null;
  }
}

function rowFromSql(row: CacheSqlRow | undefined): ConsensusCacheRow | null {
  if (!row) return null;
  const payload = parsePayload(row.payloadJson, row.symbol);
  if (!payload) return null;
  return {
    symbol: row.symbol.toUpperCase(),
    payload,
    fetchedAt: row.fetchedAt,
    expiresAt: row.expiresAt,
    parserVersion: row.parserVersion,
  };
}

const SELECT_ONE = `SELECT symbol, payload_json AS payloadJson, fetched_at AS fetchedAt,
              expires_at AS expiresAt, parser_version AS parserVersion
       FROM forward_consensus_cache WHERE symbol = ? LIMIT 1`;

/** Indexed primary-key lookup. */
export function readForwardConsensus(db: Database.Database, symbol: string): ConsensusCacheRow | null {
  ensureForwardConsensusSchema(db);
  const row = db.prepare(SELECT_ONE).get(symbol.trim().toUpperCase()) as CacheSqlRow | undefined;
  return rowFromSql(row);
}

/**
 * Indexed lookups for a bounded symbol list. Chunks IN clauses so SQLite
 * never walks the whole cache table.
 */
export function readForwardConsensusMany(
  db: Database.Database,
  symbols: readonly string[],
): Map<string, ConsensusCacheRow> {
  ensureForwardConsensusSchema(db);
  const out = new Map<string, ConsensusCacheRow>();
  const unique = [...new Set(symbols.map((item) => item.trim().toUpperCase()).filter(Boolean))];
  const chunkSize = 80;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT symbol, payload_json AS payloadJson, fetched_at AS fetchedAt,
                expires_at AS expiresAt, parser_version AS parserVersion
         FROM forward_consensus_cache WHERE symbol IN (${placeholders})`,
      )
      .all(...chunk) as CacheSqlRow[];
    for (const row of rows) {
      const parsed = rowFromSql(row);
      if (parsed) out.set(parsed.symbol, parsed);
    }
  }
  return out;
}

export function writeForwardConsensus(
  db: Database.Database,
  input: {
    symbol: string;
    payload: ForwardConsensusSnapshot;
    fetchedAt: string;
    expiresAt: string;
  },
): void {
  ensureForwardConsensusSchema(db);
  db.prepare(
    `INSERT INTO forward_consensus_cache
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
    FORWARD_CONSENSUS_PARSER_VERSION,
    input.fetchedAt,
    input.expiresAt,
  );
}

export function consensusCacheFreshness(
  row: ConsensusCacheRow,
  nowMs: number,
): "fresh" | "stale" | "expired" | "mismatch" {
  if (row.parserVersion !== FORWARD_CONSENSUS_PARSER_VERSION) return "mismatch";
  const fetched = Date.parse(row.fetchedAt);
  if (!Number.isFinite(fetched)) return "expired";
  const age = nowMs - fetched;
  if (age <= CONSENSUS_FRESH_TTL_MS) return "fresh";
  if (age <= CONSENSUS_STALE_TTL_MS) return "stale";
  return "expired";
}
