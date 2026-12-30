import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { buildFamilyContinuitySnapshot } from "@/lib/household/continuitySnapshot";
import { logError } from "@/lib/log";
import { nyYmd } from "@/lib/market/usEquitySession";

export async function GET() {
  try {
    const snapshot = buildFamilyContinuitySnapshot(getDb(), nyYmd(new Date()));
    return NextResponse.json({ ok: true, snapshot });
  } catch (e) {
    logError("reports_continuity_get_failed", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
