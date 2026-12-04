import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { addWatchlistSymbol, listWatchlist, removeWatchlistSymbol } from "@/lib/charts/watchlistStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function chartSymbol(raw: string): string | null {
  const symbol = raw.trim().toUpperCase().replace(/\./g, "-");
  if (!/^[A-Z][A-Z0-9-]{0,14}$/.test(symbol)) return null;
  return symbol;
}

/** User watchlist for the chart page. Local SQLite only. */
export async function GET() {
  return NextResponse.json({ ok: true, symbols: listWatchlist(getDb()) });
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const symbol = chartSymbol(typeof (body as { symbol?: unknown })?.symbol === "string" ? (body as { symbol: string }).symbol : "");
  if (!symbol) return NextResponse.json({ ok: false, error: "Missing symbol" }, { status: 400 });
  return NextResponse.json({ ok: true, symbols: addWatchlistSymbol(getDb(), symbol) });
}

export async function DELETE(req: Request) {
  const symbol = chartSymbol(new URL(req.url).searchParams.get("symbol") ?? "");
  if (!symbol) return NextResponse.json({ ok: false, error: "Missing symbol" }, { status: 400 });
  return NextResponse.json({ ok: true, symbols: removeWatchlistSymbol(getDb(), symbol) });
}
