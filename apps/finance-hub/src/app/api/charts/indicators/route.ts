import { NextResponse } from "next/server";

import { sanitizeIndicatorSettings } from "@/lib/charts/indicatorSettings";
import { readChartIndicatorSettings, writeChartIndicatorSettings } from "@/lib/charts/indicatorSettingsStore";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Saved chart indicator settings. Local SQLite only. Null until the Charts page has stored them. */
export async function GET() {
  return NextResponse.json({ ok: true, settings: readChartIndicatorSettings(getDb()) });
}

export async function PUT(req: Request) {
  const text = await req.text();
  if (text.length > 100_000) return NextResponse.json({ ok: false, error: "Indicator settings are too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ ok: false, error: "Invalid settings" }, { status: 400 });
  }
  const record = body as { settings?: unknown };
  const raw = "settings" in record ? record.settings : body;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return NextResponse.json({ ok: false, error: "Invalid settings" }, { status: 400 });
  }
  writeChartIndicatorSettings(getDb(), sanitizeIndicatorSettings(raw));
  return NextResponse.json({ ok: true });
}
