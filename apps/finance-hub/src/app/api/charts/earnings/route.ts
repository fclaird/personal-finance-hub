import { NextResponse } from "next/server";

import { listEarningsDatesForSymbol } from "@/lib/earnings/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function chartSymbol(raw: string): string | null {
  const symbol = raw.trim().toUpperCase().replace(/\./g, "-");
  if (!/^[A-Z][A-Z0-9-]{0,14}$/.test(symbol)) return null;
  return symbol;
}

/** Stored earnings dates for one chart ticker. Local SQLite read, indexed by symbol. */
export async function GET(req: Request) {
  const symbol = chartSymbol(new URL(req.url).searchParams.get("symbol") ?? "");
  if (!symbol) return NextResponse.json({ ok: false, error: "Missing symbol" }, { status: 400 });
  try {
    const dates = listEarningsDatesForSymbol(symbol);
    return NextResponse.json({ ok: true, symbol, dates });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ ok: false, error: message, dates: [] }, { status: 200 });
  }
}
