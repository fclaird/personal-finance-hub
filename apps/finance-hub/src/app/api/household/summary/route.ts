import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { loadBookCatalysts } from "@/lib/household/bookCatalysts";
import { loadHouseholdNetWorthStrip } from "@/lib/household/netWorthStrip";
import { logError } from "@/lib/log";
import { resolveViewScope } from "@/lib/viewScope";

export async function GET() {
  try {
    const { flavor } = await resolveViewScope();
    const db = getDb();
    const strip = loadHouseholdNetWorthStrip(db, flavor === "main" ? "main" : flavor, null);
    const catalysts = loadBookCatalysts(db);
    return NextResponse.json({ ok: true, strip, catalysts });
  } catch (e) {
    logError("household_summary_get_failed", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
