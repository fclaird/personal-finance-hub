import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { isFinnhubConfigured } from "@/lib/earnings/finnhub";
import { householdExposureForSymbol, loadHouseholdRadarContext } from "@/lib/earnings/householdRadar";
import { listEarningsRanked } from "@/lib/earnings/store";
import { earningsFinnhubSyncShouldRun, readEarningsFinnhubSyncedAt } from "@/lib/earnings/syncFreshness";

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const today = new Date().toISOString().slice(0, 10);
    const from = searchParams.get("from") ?? today;
    const to = searchParams.get("to") ?? addDays(today, 50);
    const scope = searchParams.get("scope") === "calendar" ? "calendar" : "household";

    const rows = listEarningsRanked(from, to);
    const now = Date.now();
    const db = getDb();
    const radar = loadHouseholdRadarContext(db);

    const out = rows
      .map((r) => {
        const ed = new Date(`${r.earnings_date}T12:00:00Z`).getTime();
        const daysTo = Math.round((ed - now) / 86400000);
        const symbol = r.symbol.trim().toUpperCase();
        const equity = radar.equityBySymbol.get(symbol) ?? { shares: 0, marketValue: 0 };
        const legs = radar.optionsBySymbol.get(symbol) ?? [];
        const exposure = householdExposureForSymbol(symbol, r.earnings_date, equity, legs, radar.householdEquityMv);
        const inHousehold = radar.universe.has(symbol);
        return {
          ...r,
          days_to_earnings: daysTo,
          inHousehold,
          onWatchlist: radar.watchlist.has(symbol),
          ...exposure,
        };
      })
      .filter((row) => (scope === "calendar" ? true : row.inHousehold))
      .sort((a, b) => a.earnings_date.localeCompare(b.earnings_date) || a.symbol.localeCompare(b.symbol));

    const finnhubSyncFresh = !earningsFinnhubSyncShouldRun({
      force: false,
      lastSuccessAt: readEarningsFinnhubSyncedAt(db),
      nowMs: now,
    });

    return NextResponse.json({
      ok: true,
      from,
      to,
      scope,
      finnhubConfigured: isFinnhubConfigured(),
      finnhubSyncFresh,
      rows: out,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
