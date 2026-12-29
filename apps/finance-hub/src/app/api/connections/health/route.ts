import { NextResponse } from "next/server";

import { loadDataHealth } from "@/lib/connections/dataHealth";
import { getDb } from "@/lib/db";
import { logError } from "@/lib/log";

export async function GET() {
  try {
    return NextResponse.json({ ok: true, ...loadDataHealth(getDb()) });
  } catch (e) {
    logError("connections_health_get_failed", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
