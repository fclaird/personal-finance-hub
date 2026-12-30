import type Database from "better-sqlite3";

import { taxBucketFromAccount, type TaxBucket } from "@/lib/tax/taxScope";
import type { FlavorId } from "@/lib/flavor";
import { accountsInFlavorAndPosterityWhereSql } from "@/lib/flavors/accounts";

export const DIVIDEND_TX_TYPES = ["DIVIDEND_OR_INTEREST", "DIVIDEND", "INTEREST", "CASH_DIVIDEND"] as const;

export type PostedIncomeSplit = {
  taxableYtd: number;
  shelteredYtd: number;
  taxableTrailing12m: number;
  shelteredTrailing12m: number;
  ytdTotal: number;
  trailing12mTotal: number;
  rowCount: number;
};

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

function isDividendType(type: string | null): boolean {
  const t = (type ?? "").trim().toUpperCase();
  return (DIVIDEND_TX_TYPES as readonly string[]).includes(t);
}

export function loadPostedDividendIncome(
  db: Database.Database,
  flavor: FlavorId,
  todayYmd: string,
): PostedIncomeSplit {
  const yearStart = `${todayYmd.slice(0, 4)}-01-01`;
  const trailingStart = addDaysYmd(todayYmd, -365);
  const flavorSql = accountsInFlavorAndPosterityWhereSql(flavor, "a");
  const rows = db
    .prepare(
      `
      SELECT b.trade_date AS tradeDate, b.transaction_type AS txType, b.net_amount AS amount,
             a.name AS accountName, a.nickname AS accountNickname, a.account_bucket AS accountBucket
      FROM broker_transactions b
      JOIN accounts a ON a.id = b.account_id
      WHERE b.trade_date >= @trailingStart
        AND b.trade_date <= @todayYmd
        AND ${flavorSql}
    `,
    )
    .all({ trailingStart, todayYmd }) as Array<{
    tradeDate: string;
    txType: string | null;
    amount: number | null;
    accountName: string;
    accountNickname: string | null;
    accountBucket: string | null;
  }>;

  let taxableYtd = 0;
  let shelteredYtd = 0;
  let taxableTrailing12m = 0;
  let shelteredTrailing12m = 0;
  let rowCount = 0;

  for (const row of rows) {
    if (!isDividendType(row.txType)) continue;
    const amount = row.amount;
    if (amount == null || !Number.isFinite(amount)) continue;
    rowCount += 1;
    const bucket: TaxBucket = taxBucketFromAccount(row.accountName, row.accountNickname, row.accountBucket);
    if (row.tradeDate >= trailingStart) {
      if (bucket === "taxable") taxableTrailing12m += amount;
      else shelteredTrailing12m += amount;
    }
    if (row.tradeDate >= yearStart) {
      if (bucket === "taxable") taxableYtd += amount;
      else shelteredYtd += amount;
    }
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    taxableYtd: round(taxableYtd),
    shelteredYtd: round(shelteredYtd),
    taxableTrailing12m: round(taxableTrailing12m),
    shelteredTrailing12m: round(shelteredTrailing12m),
    ytdTotal: round(taxableYtd + shelteredYtd),
    trailing12mTotal: round(taxableTrailing12m + shelteredTrailing12m),
    rowCount,
  };
}
