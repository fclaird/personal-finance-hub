import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { buildRealEstatePayload } from "@/lib/realEstate/monthly";
import { deleteValuation, parseValuationPayload, updateValuation, upsertValuations } from "@/lib/realEstate/store";
import { realEstateDenied } from "@/lib/realEstate/access";

export async function POST(req: Request) {
  const denied = await realEstateDenied();
  if (denied) return denied;
  const parsed = parseValuationPayload(await req.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  try {
    const ids = upsertValuations(getDb(), parsed.readings);
    const dashboard = await buildRealEstatePayload();
    return NextResponse.json({ ...dashboard, ids });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}

export async function PATCH(req: Request) {
  const denied = await realEstateDenied();
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  if (!id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
  try {
    updateValuation(getDb(), id, {
      asOf: typeof body?.asOf === "string" ? body.asOf : undefined,
      valueUsd: typeof body?.valueUsd === "number" ? body.valueUsd : undefined,
      lowUsd: body && "lowUsd" in body ? (typeof body.lowUsd === "number" ? body.lowUsd : null) : undefined,
      highUsd: body && "highUsd" in body ? (typeof body.highUsd === "number" ? body.highUsd : null) : undefined,
      sourceUrl: body && "sourceUrl" in body ? (typeof body.sourceUrl === "string" ? body.sourceUrl : null) : undefined,
      notes: body && "notes" in body ? (typeof body.notes === "string" ? body.notes : null) : undefined,
    });
    return NextResponse.json(await buildRealEstatePayload());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ ok: false, error: message }, { status: message === "Reading not found" ? 404 : 400 });
  }
}

export async function DELETE(req: Request) {
  const denied = await realEstateDenied();
  if (denied) return denied;
  const url = new URL(req.url);
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = (typeof body?.id === "string" ? body.id : url.searchParams.get("id") ?? "").trim();
  if (!id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
  try {
    deleteValuation(getDb(), id);
    return NextResponse.json(await buildRealEstatePayload());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ ok: false, error: message }, { status: message === "Reading not found" ? 404 : 400 });
  }
}
