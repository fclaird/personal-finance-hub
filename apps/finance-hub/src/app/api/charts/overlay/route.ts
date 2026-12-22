import { NextResponse } from "next/server";

import { loadBookOverlay } from "@/lib/charts/bookOverlay";
import { loadStockCostBasis } from "@/lib/charts/costBasisQuery";
import { floatSharesFromFundamentals } from "@/lib/charts/homily/floatShares";
import { getDb } from "@/lib/db";
import { resolveViewScope } from "@/lib/viewScope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function chartSymbol(raw: string): string | null {
  const symbol = raw.trim().toUpperCase().replace(/\./g, "-");
  if (!/^[A-Z][A-Z0-9-]{0,14}$/.test(symbol)) return null;
  return symbol;
}

function loadCachedFloatShares(db: ReturnType<typeof getDb>, symbol: string): number | null {
  const table = db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'dividend_model_symbol_fundamentals_snap'`).get();
  if (!table) return null;
  const row = db
    .prepare(
      `SELECT raw_json FROM dividend_model_symbol_fundamentals_snap WHERE symbol = ? ORDER BY captured_at DESC LIMIT 1`,
    )
    .get(symbol) as { raw_json: string | null } | undefined;
  if (!row?.raw_json) return null;
  try {
    return floatSharesFromFundamentals(JSON.parse(row.raw_json) as unknown).shares;
  } catch {
    return null;
  }
}

/** Open option strikes and expiries for one underlying. Read only. */
export async function GET(req: Request) {
  const symbol = chartSymbol(new URL(req.url).searchParams.get("symbol") ?? "");
  if (!symbol) return NextResponse.json({ ok: false, error: "Missing symbol" }, { status: 400 });
  try {
    const scope = await resolveViewScope();
    const db = getDb();
    const overlay = loadBookOverlay(db, symbol, scope.flavor, scope.dataMode);
    const costBasis = loadStockCostBasis(db, symbol, scope.flavor, scope.dataMode);
    const floatShares = loadCachedFloatShares(db, symbol);
    return NextResponse.json({ ok: true, ...overlay, costBasis, floatShares });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ ok: false, error: message, strikes: [], expiries: [], costBasis: null, floatShares: null }, { status: 500 });
  }
}
