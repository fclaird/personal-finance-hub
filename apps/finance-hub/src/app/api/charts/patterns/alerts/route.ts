import { NextResponse } from "next/server";

import {
  applyPatternAlertAction,
  candlesForPatternInterval,
  listBookPatternSymbols,
  listValidBookPatternAlerts,
  scanChartPatterns,
  todayEt,
} from "@/lib/charts/patternStateStore";
import { isPatternInterval } from "@/lib/charts/patterns";
import { resolveChartInterval } from "@/lib/charts/intervals";
import { getDb } from "@/lib/db";
import { resolveViewScope } from "@/lib/viewScope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function chartSymbol(raw: string): string | null {
  const symbol = raw.trim().toUpperCase().replace(/\./g, "-");
  if (!/^[A-Z][A-Z0-9-]{0,14}$/.test(symbol)) return null;
  return symbol;
}

/** Currently valid Book pattern alerts for today in America/New_York. Local SQLite only. */
export async function GET(req: Request) {
  try {
    const db = getDb();
    const scope = await resolveViewScope();
    const book = listBookPatternSymbols(db, { flavor: scope.flavor, dataMode: scope.dataMode });
    const url = new URL(req.url);
    const symbol = chartSymbol(url.searchParams.get("symbol") ?? "");
    const intervalRaw = resolveChartInterval(url.searchParams.get("interval") ?? "");
    const alerts = listValidBookPatternAlerts(db, { today: todayEt(), symbols: book });
    if (symbol && intervalRaw && isPatternInterval(intervalRaw)) {
      const candles = candlesForPatternInterval(db, symbol, intervalRaw);
      const scanned = candles.length > 0 ? scanChartPatterns(db, symbol, intervalRaw, candles) : null;
      return NextResponse.json({
        ok: true,
        today: todayEt(),
        alerts,
        patterns: scanned?.patterns ?? [],
        cached: scanned?.cached ?? false,
      });
    }
    return NextResponse.json({ ok: true, today: todayEt(), alerts });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/** Dismiss a Book alert for today, or permanently close that setup. Local SQLite only. */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "Invalid body" }, { status: 400 });
  }
  const record = body as { patternId?: unknown; action?: unknown };
  const patternId = typeof record.patternId === "string" ? record.patternId.trim() : "";
  const action = record.action === "dismiss-today" || record.action === "confirm-close" ? record.action : null;
  if (!patternId || !action) {
    return NextResponse.json({ ok: false, error: "patternId and action are required" }, { status: 400 });
  }
  const updated = applyPatternAlertAction(getDb(), patternId, action, { today: todayEt() });
  if (!updated) return NextResponse.json({ ok: false, error: "Unknown pattern" }, { status: 404 });
  return NextResponse.json({ ok: true, alert: updated });
}
