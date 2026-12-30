import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { loadFamilyView } from "@/lib/household/familyView";
import { detectFlavorAccountNicknameConflicts, flavorAccountNicknameConflictMessage } from "@/lib/posterityIdentity";
import { logError } from "@/lib/log";

export async function GET() {
  try {
    const db = getDb();
    const sleeves = loadFamilyView(db);
    const identityConflicts = detectFlavorAccountNicknameConflicts(db);
    return NextResponse.json({
      ok: true,
      sleeves,
      identityWarning: flavorAccountNicknameConflictMessage(identityConflicts),
    });
  } catch (e) {
    logError("family_get_failed", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
