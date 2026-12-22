import { NextResponse } from "next/server";

import { loadCompanyOverview } from "@/lib/companyOverview/loadOverview";
import { normCompanySymbol } from "@/lib/companyOverview/symbolRail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Aggregated company overview. Slow providers time out independently. Read only. */
export async function GET(req: Request) {
  const symbol = normCompanySymbol(new URL(req.url).searchParams.get("symbol") ?? "");
  if (!symbol) return NextResponse.json({ ok: false, error: "Missing symbol" }, { status: 400 });
  try {
    const payload = await loadCompanyOverview(symbol);
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 502 },
    );
  }
}
