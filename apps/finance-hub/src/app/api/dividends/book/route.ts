import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { buildSchwabDividendBook } from "@/lib/dividends/schwabDividendBook";
import { getBookLiveStartedAt } from "@/lib/dividends/bookForwardSnap";
import { buildDividendWave4Extras } from "@/lib/dividends/wave4Extras";
import { resolveViewScope } from "@/lib/viewScope";

export async function GET() {
  const db = getDb();
  const { flavor } = await resolveViewScope();
  const book = await buildSchwabDividendBook(db, { fetchLiveData: false, flavor });
  const liveStartedAt = getBookLiveStartedAt(db);
  const extras = buildDividendWave4Extras(db, flavor, book.dividendRows);
  return NextResponse.json({
    ok: true,
    banner: book.banner,
    liveStartedAt,
    hasSchwabSnapshots: book.banner.snapshotAsOf != null,
    posted: extras.posted,
    taxIncome: extras.taxIncome,
    assignmentWarnings: extras.assignmentWarnings,
    projection: extras.projection,
  });
}
