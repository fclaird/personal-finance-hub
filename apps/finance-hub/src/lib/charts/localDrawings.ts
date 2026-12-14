import { parseDrawingDocument, type DrawingDocument } from "@/lib/charts/drawings";

/**
 * Older chart builds kept drawings in the WKWebView localStorage.
 * The key is a map of symbol to drawing document. Current builds save to SQLite.
 */
export const LOCAL_DRAWINGS_KEY = "fh.chart.drawings.v1";

type Box = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function localDrawingsFor(storage: Box, symbol: string): DrawingDocument | null {
  const key = symbol.trim().toUpperCase();
  if (!key) return null;
  return readMap(storage)[key] ?? null;
}

/** Drop one symbol from the local map. Other symbols stay until their own chart opens. */
export function forgetLocalDrawings(storage: Box, symbol: string): void {
  const key = symbol.trim().toUpperCase();
  const map = readMap(storage);
  if (!map[key]) return;
  delete map[key];
  writeMap(storage, map);
}

/**
 * Keep every line. The server copy wins on a shared id.
 * `migrated` means the caller should PUT the merged document, then forget the local copy.
 */
export function mergeLocalDrawings(
  server: DrawingDocument,
  local: DrawingDocument | null,
): { document: DrawingDocument; migrated: boolean } {
  if (!local || local.drawings.length === 0) return { document: server, migrated: false };
  if (server.drawings.length === 0) return { document: local, migrated: true };
  const ids = new Set(server.drawings.map((drawing) => drawing.id));
  const extra = local.drawings.filter((drawing) => !ids.has(drawing.id));
  if (extra.length === 0) return { document: server, migrated: false };
  return {
    document: { ...server, drawings: server.drawings.concat(extra).slice(0, 200) },
    migrated: true,
  };
}

function readMap(storage: Box): Record<string, DrawingDocument> {
  const raw = storage.getItem(LOCAL_DRAWINGS_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, DrawingDocument> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const symbol = key.trim().toUpperCase();
      const document = parseDrawingDocument(value);
      if (!symbol || !document) continue;
      out[symbol] = document;
    }
    return out;
  } catch {
    return {};
  }
}

function writeMap(storage: Box, map: Record<string, DrawingDocument>): void {
  const symbols = Object.keys(map);
  if (symbols.length === 0) {
    storage.removeItem(LOCAL_DRAWINGS_KEY);
    return;
  }
  storage.setItem(LOCAL_DRAWINGS_KEY, JSON.stringify(map));
}
