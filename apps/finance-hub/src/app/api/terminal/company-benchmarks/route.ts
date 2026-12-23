import { NextResponse } from "next/server";

import { loadChartCandles } from "@/lib/charts/loadCandles";
import type { ChartCandle } from "@/lib/charts/types";
import { parseCustomBenchmarkSymbol } from "@/lib/market/performanceBenchmarks";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SYMBOLS = 12;

function candleDate(candle: ChartCandle): string | null {
  if (typeof candle.time === "string" && /^\d{4}-\d{2}-\d{2}/.test(candle.time)) return candle.time.slice(0, 10);
  if (typeof candle.time === "number" && Number.isFinite(candle.time)) {
    return new Date(candle.time * 1000).toISOString().slice(0, 10);
  }
  return null;
}

function parseSymbols(raw: string | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    const symbol = parseCustomBenchmarkSymbol(part);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push(symbol);
    if (out.length >= MAX_SYMBOLS) break;
  }
  return out;
}

/** Daily closes for company-chart benchmark overlays. Reuses the Yahoo/Schwab candle cache. Read only. */
export async function GET(req: Request) {
  const symbols = parseSymbols(new URL(req.url).searchParams.get("symbols"));
  if (symbols.length === 0) {
    return NextResponse.json({ ok: false, error: "Missing symbols" }, { status: 400 });
  }
  try {
    const db = getDb();
    const series: Record<string, Array<{ date: string; close: number }>> = {};
    await Promise.all(
      symbols.map(async (symbol) => {
        const loaded = await loadChartCandles(db, symbol, "1d");
        const bars: Array<{ date: string; close: number }> = [];
        for (const candle of loaded.candles) {
          const date = candleDate(candle);
          if (!date || !(candle.close > 0)) continue;
          bars.push({ date, close: candle.close });
        }
        series[symbol] = bars;
      }),
    );
    return NextResponse.json({ ok: true, series }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 502 },
    );
  }
}
