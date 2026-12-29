import type Database from "better-sqlite3";

import { getUnderlyingExposureRollup } from "@/lib/analytics/optionsExposure";
import { getEarningsSymbolUniverse, listAppWatchlistSymbols } from "@/lib/earnings/universe";
import { latestSnapshotIds } from "@/lib/holdings/latestSnapshots";
import { normalizeOptionUnderlying } from "@/lib/options/optionUnderlying";
import { underlyingTickerFromOptionSymbol } from "@/lib/options/optionUnderlying";

export type HouseholdOptionLeg = {
  quantity: number;
  delta: number | null;
  expiration: string | null;
  right: "C" | "P" | null;
};

export type HouseholdRadarExposure = {
  sharesHeld: number;
  marketValue: number;
  marketValuePct: number;
  openOptionContracts: number;
  netDelta: number;
  nearestExpiry: string | null;
  shortOptionThroughEarnings: boolean;
};

function parseOcc(symbol: string | null): { expiration: string; right: "C" | "P" } | null {
  if (!symbol) return null;
  const s = symbol.replace(/\s+/g, " ").trim();
  const m = s.match(/([0-9]{6})([CP])([0-9]{8})$/);
  if (!m) return null;
  const yy = Number(m[1]!.slice(0, 2));
  const mm = m[1]!.slice(2, 4);
  const dd = m[1]!.slice(4, 6);
  return { expiration: `${2000 + yy}-${mm}-${dd}`, right: m[2] as "C" | "P" };
}

export function shortOptionThroughEarnings(legs: HouseholdOptionLeg[], earningsDate: string): boolean {
  return legs.some((leg) => {
    if (!(leg.quantity < 0)) return false;
    if (leg.right !== "C" && leg.right !== "P") return false;
    if (!leg.expiration) return false;
    return leg.expiration >= earningsDate;
  });
}

export function householdExposureForSymbol(
  symbol: string,
  earningsDate: string,
  equity: { shares: number; marketValue: number },
  legs: HouseholdOptionLeg[],
  householdEquityMv: number,
): HouseholdRadarExposure {
  const expiries = legs.map((leg) => leg.expiration).filter((value): value is string => Boolean(value)).sort();
  const netDelta = legs.reduce((sum, leg) => sum + (leg.delta != null && Number.isFinite(leg.delta) ? leg.quantity * 100 * leg.delta : 0), 0);
  return {
    sharesHeld: equity.shares,
    marketValue: equity.marketValue,
    marketValuePct: householdEquityMv !== 0 ? equity.marketValue / householdEquityMv : 0,
    openOptionContracts: legs.reduce((sum, leg) => sum + Math.abs(leg.quantity), 0),
    netDelta,
    nearestExpiry: expiries[0] ?? null,
    shortOptionThroughEarnings: shortOptionThroughEarnings(legs, earningsDate),
  };
}

export function loadHouseholdRadarContext(db: Database.Database): {
  universe: Set<string>;
  watchlist: Set<string>;
  equityBySymbol: Map<string, { shares: number; marketValue: number }>;
  optionsBySymbol: Map<string, HouseholdOptionLeg[]>;
  householdEquityMv: number;
} {
  const universe = new Set(getEarningsSymbolUniverse(500, db));
  const watchlist = new Set(listAppWatchlistSymbols(db));
  const snapshotIds = latestSnapshotIds(db, "all_synced", "main");
  const equityBySymbol = new Map<string, { shares: number; marketValue: number }>();
  const optionsBySymbol = new Map<string, HouseholdOptionLeg[]>();
  if (snapshotIds.length === 0) {
    return { universe, watchlist, equityBySymbol, optionsBySymbol, householdEquityMv: 0 };
  }

  const hasGreeks = Boolean(db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='option_greeks'`).get());
  const rows = db
    .prepare(
      `
      SELECT
        s.security_type AS securityType,
        s.symbol AS symbol,
        us.symbol AS underlying,
        p.quantity AS quantity,
        p.market_value AS marketValue,
        ${hasGreeks ? "og.delta" : "NULL"} AS delta
      FROM positions p
      JOIN securities s ON s.id = p.security_id
      LEFT JOIN securities us ON us.id = s.underlying_security_id
      ${hasGreeks ? "LEFT JOIN option_greeks og ON og.position_id = p.id" : ""}
      WHERE p.snapshot_id IN (SELECT value FROM json_each(@snaps))
        AND s.security_type != 'cash'
    `,
    )
    .all({ snaps: JSON.stringify(snapshotIds) }) as Array<{
    securityType: string;
    symbol: string | null;
    underlying: string | null;
    quantity: number | null;
    marketValue: number | null;
    delta: number | null;
  }>;

  for (const row of rows) {
    if (row.securityType === "option") {
      const und = (normalizeOptionUnderlying(row.underlying, row.symbol) || underlyingTickerFromOptionSymbol(row.symbol) || "")
        .trim()
        .toUpperCase();
      if (!und || und === "UNKNOWN") continue;
      const parsed = parseOcc(row.symbol);
      const list = optionsBySymbol.get(und) ?? [];
      list.push({
        quantity: row.quantity ?? 0,
        delta: row.delta,
        expiration: parsed?.expiration ?? null,
        right: parsed?.right ?? null,
      });
      optionsBySymbol.set(und, list);
      continue;
    }
    const sym = (row.symbol ?? "").trim().toUpperCase();
    if (!sym) continue;
    const prev = equityBySymbol.get(sym) ?? { shares: 0, marketValue: 0 };
    prev.shares += row.quantity ?? 0;
    prev.marketValue += row.marketValue ?? 0;
    equityBySymbol.set(sym, prev);
  }

  let householdEquityMv = 0;
  try {
    const exposure = getUnderlyingExposureRollup("auto", undefined, "main", db);
    householdEquityMv = exposure.reduce((sum, row) => sum + row.spotMarketValue, 0);
  } catch {
    householdEquityMv = [...equityBySymbol.values()].reduce((sum, row) => sum + row.marketValue, 0);
  }

  return { universe, watchlist, equityBySymbol, optionsBySymbol, householdEquityMv };
}
