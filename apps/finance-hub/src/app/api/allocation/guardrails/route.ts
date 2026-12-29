import { NextResponse } from "next/server";

import { cashFromAssetClass, evaluateGuardrails, readGuardrails, writeGuardrails } from "@/lib/allocation/guardrails";
import { getConsolidatedAllocation } from "@/lib/analytics/allocation";
import { fetchPortfolioEquityMarkPriceMap, getUnderlyingExposureRollup } from "@/lib/analytics/optionsExposure";
import { getDb } from "@/lib/db";
import { logError } from "@/lib/log";
import { resolveViewScope } from "@/lib/viewScope";

export async function GET() {
  try {
    const { flavor, dataMode: mode } = await resolveViewScope();
    const db = getDb();
    const settings = readGuardrails(db);
    const equityMarks = await fetchPortfolioEquityMarkPriceMap(db, mode, flavor);
    const exposure = getUnderlyingExposureRollup(mode, equityMarks, flavor);
    const allocation = getConsolidatedAllocation(true, mode, equityMarks, flavor);
    const evaluation = evaluateGuardrails({
      settings,
      rows: exposure,
      cashUsd: cashFromAssetClass(allocation.byAssetClass),
    });
    return NextResponse.json({ ok: true, ...evaluation });
  } catch (e) {
    logError("allocation_guardrails_get_failed", e);
    const err = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: err }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const db = getDb();
    const settings = writeGuardrails(db, {
      maxSingleNamePct: typeof body.maxSingleNamePct === "number" ? body.maxSingleNamePct : undefined,
      minCashFloorUsd: typeof body.minCashFloorUsd === "number" ? body.minCashFloorUsd : undefined,
      routeTaxablePct: typeof body.routeTaxablePct === "number" ? body.routeTaxablePct : undefined,
      routeIraPct: typeof body.routeIraPct === "number" ? body.routeIraPct : undefined,
      route529Pct: typeof body.route529Pct === "number" ? body.route529Pct : undefined,
    });
    return NextResponse.json({ ok: true, settings });
  } catch (e) {
    logError("allocation_guardrails_post_failed", e);
    const err = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: err }, { status: 500 });
  }
}
