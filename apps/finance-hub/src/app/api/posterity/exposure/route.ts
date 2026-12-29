import { NextResponse } from "next/server";

import { EFFECTIVE_OPTION_DELTA_SQL, impliedPriceMapForSnapshot } from "@/lib/analytics/optionsExposure";
import { getDb } from "@/lib/db";
import { isPosterityAccountId, POSTERITY_ACCOUNT_IDS } from "@/lib/posterity";
import { detectFlavorAccountNicknameConflicts, flavorAccountNicknameConflictMessage } from "@/lib/posterityIdentity";
import { posteritySnapshotSummary } from "@/lib/posteritySnapshot";
import { normalizeOptionUnderlying } from "@/lib/options/optionUnderlying";

type ExposureRow = {
  underlyingSymbol: string;
  spotMarketValue: number;
  heldShares: number;
  syntheticMarketValue: number;
  syntheticShares: number;
};

const DEFAULT_CONTRACT_MULTIPLIER = 100;

function normId(s: string) {
  return (s ?? "").trim();
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const accountId = normId(url.searchParams.get("accountId") ?? "");
    if (!accountId) return NextResponse.json({ ok: false, error: "Missing accountId" }, { status: 400 });
    if (!isPosterityAccountId(accountId)) {
      return NextResponse.json(
        { ok: false, error: `Invalid posterity accountId. Expected one of: ${POSTERITY_ACCOUNT_IDS.join(", ")}` },
        { status: 400 },
      );
    }

    const db = getDb();
    const summary = posteritySnapshotSummary(db, accountId);
    const identityConflicts = detectFlavorAccountNicknameConflicts(db);
    const identityWarning = flavorAccountNicknameConflictMessage(identityConflicts);
    const snapshotId = summary.snapshotId;
    if (!snapshotId) {
      return NextResponse.json({
        ok: true,
        accountId,
        snapshotId: null,
        asOf: null,
        cashBalance: 0,
        equityMarketValue: 0,
        totalAccountValue: 0,
        identityWarning,
        identityConflicts,
        exposure: [] satisfies ExposureRow[],
      });
    }

    const spot = db
      .prepare(
        `
      SELECT
        COALESCE(sec.symbol, 'UNKNOWN') AS symbol,
        SUM(COALESCE(p.market_value, 0)) AS mv,
        SUM(COALESCE(p.quantity, 0)) AS qty
      FROM positions p
      JOIN securities sec ON sec.id = p.security_id
      WHERE p.snapshot_id = ?
        AND sec.security_type != 'option'
        AND sec.security_type != 'cash'
      GROUP BY COALESCE(sec.symbol, 'UNKNOWN')
    `,
      )
      .all(snapshotId) as Array<{ symbol: string; mv: number; qty: number }>;

    const syntheticRows = db
      .prepare(
        `
      SELECT
        us.symbol AS us_symbol,
        sec.symbol AS option_symbol,
        p.quantity * ? * (${EFFECTIVE_OPTION_DELTA_SQL}) AS synthetic_shares
      FROM positions p
      JOIN holding_snapshots hs ON hs.id = p.snapshot_id
      JOIN securities sec ON sec.id = p.security_id
      LEFT JOIN securities us ON us.id = sec.underlying_security_id
      LEFT JOIN option_greeks og ON og.position_id = p.id
      WHERE p.snapshot_id = ?
        AND sec.security_type = 'option'
    `,
      )
      .all(DEFAULT_CONTRACT_MULTIPLIER, snapshotId) as Array<{
      us_symbol: string | null;
      option_symbol: string | null;
      synthetic_shares: number;
    }>;

    const implied = impliedPriceMapForSnapshot(db, snapshotId);

    const bySym = new Map<string, ExposureRow>();
    for (const r of spot) {
      const sym = (r.symbol ?? "").trim().toUpperCase();
      if (!sym || sym === "CASH") continue;
      bySym.set(sym, {
        underlyingSymbol: sym,
        spotMarketValue: r.mv ?? 0,
        heldShares: r.qty ?? 0,
        syntheticMarketValue: 0,
        syntheticShares: 0,
      });
    }

    for (const row of syntheticRows) {
      const sym = normalizeOptionUnderlying(row.us_symbol, row.option_symbol);
      if (sym === "CASH") continue;
      const prev =
        bySym.get(sym) ??
        ({
          underlyingSymbol: sym,
          spotMarketValue: 0,
          heldShares: 0,
          syntheticMarketValue: 0,
          syntheticShares: 0,
        } satisfies ExposureRow);
      const sh = row.synthetic_shares ?? 0;
      prev.syntheticShares += sh;
      const px = implied.get(sym) ?? 0;
      prev.syntheticMarketValue += sh * px;
      bySym.set(sym, prev);
    }

    const exposure = Array.from(bySym.values()).sort(
      (a, b) => Math.abs(b.spotMarketValue + b.syntheticMarketValue) - Math.abs(a.spotMarketValue + a.syntheticMarketValue),
    );

    return NextResponse.json({
      ok: true,
      accountId,
      snapshotId,
      asOf: summary.asOf,
      cashBalance: summary.cashBalance,
      equityMarketValue: summary.equityMarketValue,
      totalAccountValue: summary.totalAccountValue,
      identityWarning,
      identityConflicts,
      exposure,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
