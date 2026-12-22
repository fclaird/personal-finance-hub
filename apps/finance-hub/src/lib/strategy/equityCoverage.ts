import type Database from "better-sqlite3";

import { instructionKind } from "@/lib/strategy/optionParse";

function nextIsoDate(ymd: string): string {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  const d = Number(ymd.slice(8, 10));
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * Long share quantity available to cover short calls.
 * Prefers the latest snapshot on or before `asOfDate` (or the latest snapshot when omitted);
 * falls back to net equity TRADE activity on or before asOfDate.
 * Later share purchases must not cover a historical naked short call.
 */
export function longShareQuantityForUnderlying(
  db: Database.Database,
  accountId: string,
  underlyingSymbol: string,
  asOfDate?: string | null,
): number {
  const u = (underlyingSymbol ?? "").trim().toUpperCase();
  if (!u || !accountId) return 0;
  const asOf = asOfDate?.trim() ? asOfDate.trim().slice(0, 10) : null;
  // substr(as_of, 1, 10) <= asOf includes every timestamp on that calendar day.
  // The next ISO date is a strict upper bound and can use (account_id, as_of).
  const asOfEnd = asOf ? nextIsoDate(asOf) : null;

  const snap = db
    .prepare(
      `
      SELECT COALESCE(SUM(p.quantity), 0) AS qty
      FROM positions p
      JOIN securities s ON s.id = p.security_id
      WHERE p.snapshot_id = (
        SELECT hs.id
        FROM holding_snapshots hs
        WHERE hs.account_id = @accountId
          AND (@asOfEnd IS NULL OR hs.as_of < @asOfEnd)
        ORDER BY hs.as_of DESC
        LIMIT 1
      )
        AND s.security_type != 'option'
        AND s.security_type != 'cash'
        AND UPPER(TRIM(s.symbol)) = @u
    `,
    )
    .get({ accountId, u, asOfEnd }) as { qty: number };
  if (snap.qty > 0) return snap.qty;

  // Equity symbols are stored uppercased. The index is (account_id, asset_type, symbol, trade_date).
  // UPPER(TRIM(COALESCE(symbol, ...))) scanned every fill in the account.
  const rows = db
    .prepare(
      `
      SELECT quantity, instruction
      FROM broker_transactions
      WHERE account_id = @accountId
        AND asset_type = 'EQUITY'
        AND symbol = @u
        AND (@asOf IS NULL OR trade_date <= @asOf)
      UNION ALL
      SELECT quantity, instruction
      FROM broker_transactions
      WHERE account_id = @accountId
        AND asset_type = 'EQUITY'
        AND symbol IS NULL
        AND underlying_symbol = @u
        AND (@asOf IS NULL OR trade_date <= @asOf)
    `,
    )
    .all({ accountId, u, asOf }) as Array<{
    quantity: number | null;
    instruction: string | null;
  }>;

  let net = 0;
  for (const r of rows) {
    const q = Math.abs(r.quantity ?? 0);
    if (!q) continue;
    const kind = instructionKind(r.instruction);
    if (kind === "buy_open" || kind === "buy_close") net += q;
    else if (kind === "sell_open" || kind === "sell_close") net -= q;
  }
  return net;
}

/** True when long shares cover |shortCallContracts| × 100. */
export function hasCoveringShares(
  db: Database.Database,
  accountId: string | null | undefined,
  underlyingSymbol: string,
  shortCallContracts: number,
  asOfDate?: string | null,
): boolean {
  if (!accountId) return false;
  const need = Math.abs(shortCallContracts) * 100;
  if (!Number.isFinite(need) || need <= 0) return false;
  return longShareQuantityForUnderlying(db, accountId, underlyingSymbol, asOfDate) + 1e-9 >= need;
}
