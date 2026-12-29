import { NextResponse } from "next/server";

import { getDb } from "@/lib/db";
import { isPosterityAccountId, POSTERITY_ACCOUNT_IDS } from "@/lib/posterity";
import { detectFlavorAccountNicknameConflicts, flavorAccountNicknameConflictMessage } from "@/lib/posterityIdentity";
import { posteritySnapshotSummary } from "@/lib/posteritySnapshot";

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
        positions: [],
      });
    }

    const rows = db
      .prepare(
        `
      SELECT
        p.id AS positionId,
        p.snapshot_id AS snapshotId,
        a.id AS accountId,
        a.name AS accountName,
        a.nickname AS accountNickname,
        s.security_type AS securityType,
        s.symbol AS symbol,
        us.symbol AS underlyingSymbol,
        s.option_type AS optionType,
        s.expiration_date AS expirationDate,
        s.strike_price AS strikePrice,
        p.quantity AS quantity,
        p.price AS averagePrice,
        p.market_value AS marketValue,
        p.metadata_json AS metadataJson,
        og.delta AS delta,
        og.gamma AS gamma,
        og.theta AS theta,
        og.vega AS vega,
        og.iv AS iv,
        og.updated_at AS greeksUpdatedAt
      FROM positions p
      JOIN holding_snapshots hs ON hs.id = p.snapshot_id
      JOIN accounts a ON a.id = hs.account_id
      JOIN securities s ON s.id = p.security_id
      LEFT JOIN securities us ON us.id = s.underlying_security_id
      LEFT JOIN option_greeks og ON og.position_id = p.id
      WHERE p.snapshot_id = ?
      ORDER BY
        CASE WHEN s.security_type = 'cash' THEN 0 ELSE 1 END ASC,
        COALESCE(UPPER(us.symbol), UPPER(s.symbol), 'UNKNOWN') ASC,
        CASE WHEN s.security_type = 'option' THEN 1 ELSE 0 END ASC,
        UPPER(COALESCE(s.symbol, '')) ASC
    `,
      )
      .all(snapshotId);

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
      positions: rows,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
