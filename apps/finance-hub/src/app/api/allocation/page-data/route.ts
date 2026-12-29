import { NextResponse } from "next/server";

import { getAllocationByAccount, getConsolidatedAllocation, type AllocationBucket } from "@/lib/analytics/allocation";
import {
  fetchPortfolioEquityMarkPriceMap,
  getUnderlyingExposureByBucket,
  rollupExposureBuckets,
} from "@/lib/analytics/optionsExposure";
import { getDb } from "@/lib/db";
import { logError } from "@/lib/log";
import { ensureFreshOptionData } from "@/lib/schwab/ensureOptionGreeks";
import { resolveViewScope } from "@/lib/viewScope";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const includeSynthetic = url.searchParams.get("synthetic") !== "0";
    const { flavor, dataMode: mode } = await resolveViewScope();
    const includeAllocation = url.searchParams.get("lite") !== "1";
    await ensureFreshOptionData();
    const db = getDb();
    const equityMarks = await fetchPortfolioEquityMarkPriceMap(db, mode, flavor);
    const buckets = getUnderlyingExposureByBucket(mode, equityMarks, flavor);
    const exposure = rollupExposureBuckets(buckets);
    let byAssetClass: AllocationBucket[] = [];
    let totalMarketValue = 0;
    let accounts: Awaited<ReturnType<typeof getAllocationByAccount>> = [];
    let syntheticEquityMv = 0;

    if (includeAllocation) {
      const allocation = getConsolidatedAllocation(
        includeSynthetic,
        mode,
        includeSynthetic ? equityMarks : undefined,
        flavor,
      );
      byAssetClass = allocation.byAssetClass;
      totalMarketValue = allocation.totalMarketValue;
      syntheticEquityMv = includeSynthetic
        ? exposure.reduce((sum, e) => sum + e.syntheticMarketValue, 0)
        : 0;
      accounts = getAllocationByAccount(includeSynthetic, mode, equityMarks, flavor);
    } else {
      syntheticEquityMv = exposure.reduce((sum, e) => sum + e.syntheticMarketValue, 0);
    }

    return NextResponse.json({
      ok: true,
      mode,
      includeSynthetic,
      exposure,
      buckets,
      byAssetClass,
      totalMarketValue,
      syntheticEquityMv,
      accounts,
    });
  } catch (e) {
    logError("allocation_page_data_failed", e);
    const err = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: err }, { status: 500 });
  }
}
