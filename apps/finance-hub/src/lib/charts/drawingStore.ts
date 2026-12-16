import type Database from "better-sqlite3";

import type { Drawing, DrawingDocument } from "@/lib/charts/drawings";
import { emptyDrawingDocument, parseDrawingDocument } from "@/lib/charts/drawings";

export function readDrawingDocument(db: Database.Database, symbol: string): DrawingDocument {
  const row = db.prepare(`SELECT document_json FROM chart_drawings WHERE symbol = ?`).get(symbol) as
    | { document_json: string }
    | undefined;
  if (!row) return emptyDrawingDocument();
  try {
    return parseDrawingDocument(JSON.parse(row.document_json)) ?? emptyDrawingDocument();
  } catch {
    return emptyDrawingDocument();
  }
}

export function writeDrawingDocument(db: Database.Database, symbol: string, document: DrawingDocument): void {
  db.prepare(
    `INSERT INTO chart_drawings (symbol, document_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(symbol) DO UPDATE SET document_json = excluded.document_json, updated_at = datetime('now')`,
  ).run(symbol, JSON.stringify(document));
}

/** Drawings for the phone bundle. Empty documents are left out. Symbols keep the caller's order. */
export function listPhoneDrawings(db: Database.Database, symbols: readonly string[]): Record<string, Drawing[]> {
  const out: Record<string, Drawing[]> = {};
  const table = db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'chart_drawings'`).get();
  if (!table) return out;
  const stmt = db.prepare(`SELECT document_json FROM chart_drawings WHERE symbol = ?`);
  const seen = new Set<string>();
  for (const raw of symbols) {
    const symbol = raw.trim().toUpperCase();
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    const row = stmt.get(symbol) as { document_json: string } | undefined;
    if (!row) continue;
    let document: DrawingDocument | null = null;
    try {
      document = parseDrawingDocument(JSON.parse(row.document_json));
    } catch {
      document = null;
    }
    if (!document || document.drawings.length === 0) continue;
    out[symbol] = document.drawings;
  }
  return out;
}
