import { NextResponse } from "next/server";

import { parseCompareSymbols } from "@/lib/companyOverview/compareSymbols";
import { loadCompanyCompare } from "@/lib/companyOverview/loadCompanyCompare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Batched overview, financials, and daily closes for `/compare?symbols=`. Read only. */
export async function GET(req: Request) {
  const symbols = parseCompareSymbols(new URL(req.url).searchParams.get("symbols"));
  if (symbols.length === 0) return NextResponse.json({ ok: false, error: "Missing symbols" }, { status: 400 });
  try {
    const rows = await loadCompanyCompare(symbols);
    return NextResponse.json({ ok: true, symbols, rows }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 502 },
    );
  }
}
