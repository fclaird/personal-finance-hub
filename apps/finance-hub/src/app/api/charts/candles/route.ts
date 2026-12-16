import { NextResponse } from "next/server";

import { resolveChartInterval } from "@/lib/charts/intervals";
import { loadChartCandles } from "@/lib/charts/loadCandles";
import type { ChartCandle, ChartInterval, ChartQuoteMeta } from "@/lib/charts/types";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function chartSymbol(raw: string): string | null {
  const symbol = raw.trim().toUpperCase().replace(/\./g, "-");
  if (!/^[A-Z][A-Z0-9-]{0,14}$/.test(symbol)) return null;
  return symbol;
}

export type CandleLoad = {
  symbol: string;
  interval: ChartInterval;
  candles: ChartCandle[];
  meta: ChartQuoteMeta;
  fromCache: boolean;
  stale?: boolean;
};

export type CandleLoader = (symbol: string, interval: ChartInterval) => Promise<CandleLoad>;

/** Daily and intraday OHLCV from Yahoo, cached in SQLite. Read only. */
export async function readCandlesRequest(req: Request, load: CandleLoader): Promise<Response> {
  try {
    const url = new URL(req.url);
    const symbol = chartSymbol(url.searchParams.get("symbol") ?? "");
    const interval = resolveChartInterval(url.searchParams.get("interval") ?? "1d");
    if (!symbol) return NextResponse.json({ ok: false, error: "Missing symbol" }, { status: 400 });
    if (!interval) return NextResponse.json({ ok: false, error: "Invalid interval" }, { status: 400 });
    const loaded = await load(symbol, interval);
    return NextResponse.json({ ok: true, ...loaded, interval });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}

export async function GET(req: Request) {
  const db = getDb();
  return readCandlesRequest(req, (symbol, interval) => loadChartCandles(db, symbol, interval));
}
