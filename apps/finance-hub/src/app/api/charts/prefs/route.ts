import { NextResponse } from "next/server";

import { migrateChartPrefs } from "@/lib/charts/chartPrefs";
import { readStoredChartPrefs, writeStoredChartPrefs } from "@/lib/charts/chartPrefsStore";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Saved Charts prefs blob. Local SQLite only. Null until the Charts page has stored it. */
export async function GET() {
  return NextResponse.json({ ok: true, prefs: readStoredChartPrefs(getDb()) });
}

export async function PUT(req: Request) {
  const text = await req.text();
  if (text.length > 100_000) return NextResponse.json({ ok: false, error: "Chart prefs are too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "Invalid prefs" }, { status: 400 });
  }
  const record = body as { prefs?: unknown };
  const raw = "prefs" in record ? record.prefs : body;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return NextResponse.json({ ok: false, error: "Invalid prefs" }, { status: 400 });
  }
  writeStoredChartPrefs(getDb(), migrateChartPrefs(raw));
  return NextResponse.json({ ok: true });
}
