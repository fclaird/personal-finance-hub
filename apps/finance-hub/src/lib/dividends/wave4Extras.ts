import type Database from "better-sqlite3";

import { loadOptionRiskSummary } from "@/lib/alerts/optionRisk";
import { latestSnapshotScopeForMode } from "@/lib/holdings/latestSnapshots";
import type { FlavorId } from "@/lib/flavor";
import { nyYmd } from "@/lib/market/usEquitySession";
import { taxBucketFromAccount, type TaxBucket } from "@/lib/tax/taxScope";
import { holdingAnnualDivUsd } from "@/lib/dividends/holdingYieldPct";
import { loadPostedDividendIncome, type PostedIncomeSplit } from "@/lib/dividends/postedIncome";
import { exDivEarlyAssignmentWarning, type ExDivAssignmentWarning } from "@/lib/dividends/exDivAssignment";
import { projectTwelveMonthIncome, type IncomeProjectionBars } from "@/lib/dividends/incomeProjection";
import type { SchwabDividendBookRow } from "@/lib/dividends/schwabDividendBook";

export type DividendTaxIncome = {
  taxableAnnual: number;
  shelteredAnnual: number;
};

export type DividendWave4Extras = {
  posted: PostedIncomeSplit;
  taxIncome: DividendTaxIncome;
  assignmentWarnings: ExDivAssignmentWarning[];
  projection: IncomeProjectionBars;
};

function accountLookup(db: Database.Database): Map<string, { name: string; nickname: string | null; accountBucket: string | null }> {
  const rows = db
    .prepare(`SELECT id, name, nickname, account_bucket AS accountBucket FROM accounts`)
    .all() as Array<{ id: string; name: string; nickname: string | null; accountBucket: string | null }>;
  return new Map(rows.map((row) => [row.id, row]));
}

function rowTaxBucket(
  row: SchwabDividendBookRow,
  lookup: Map<string, { name: string; nickname: string | null; accountBucket: string | null }>,
): TaxBucket {
  let taxable = 0;
  let sheltered = 0;
  for (const id of row.accountIds) {
    const meta = lookup.get(id);
    if (!meta) continue;
    if (taxBucketFromAccount(meta.name, meta.nickname, meta.accountBucket) === "taxable") taxable += 1;
    else sheltered += 1;
  }
  if (taxable > 0 && sheltered === 0) return "taxable";
  if (sheltered > 0 && taxable === 0) return "tax_sheltered";
  return taxable >= sheltered ? "taxable" : "tax_sheltered";
}

export function buildDividendWave4Extras(
  db: Database.Database,
  flavor: FlavorId,
  dividendRows: SchwabDividendBookRow[],
): DividendWave4Extras {
  const lookup = accountLookup(db);
  let taxableAnnual = 0;
  let shelteredAnnual = 0;
  const projectionRows: Array<{ annualUsd: number; taxBucket: TaxBucket }> = [];
  const byUnderlying = new Map<string, SchwabDividendBookRow>();
  for (const row of dividendRows) {
    const annual = holdingAnnualDivUsd(row) ?? 0;
    const bucket = rowTaxBucket(row, lookup);
    if (bucket === "taxable") taxableAnnual += annual;
    else shelteredAnnual += annual;
    projectionRows.push({ annualUsd: annual, taxBucket: bucket });
    byUnderlying.set(row.symbol.toUpperCase(), row);
  }

  const assignmentWarnings: ExDivAssignmentWarning[] = [];
  try {
    const summary = loadOptionRiskSummary(db, {
      scope: latestSnapshotScopeForMode("auto"),
      flavor,
    });
    for (const pos of summary.positions) {
      if (pos.right !== "C" || !(pos.quantity < 0)) continue;
      const holding = byUnderlying.get(pos.underlying.toUpperCase());
      const divPerShare =
        holding?.annualDivEst != null && Number.isFinite(holding.annualDivEst) ? holding.annualDivEst / 4 : null;
      const warning = exDivEarlyAssignmentWarning({
        symbol: pos.symbol,
        underlying: pos.underlying,
        quantity: pos.quantity,
        strike: pos.strike,
        spot: pos.spot,
        mark: pos.markPrice,
        expiration: pos.expiration,
        nextExDate: holding?.nextExDate ?? null,
        dividendPerShare: divPerShare,
      });
      if (warning) assignmentWarnings.push(warning);
    }
  } catch {
    /* option risk is best-effort on the dividends page */
  }

  return {
    posted: loadPostedDividendIncome(db, flavor, nyYmd(new Date())),
    taxIncome: {
      taxableAnnual: Math.round(taxableAnnual * 100) / 100,
      shelteredAnnual: Math.round(shelteredAnnual * 100) / 100,
    },
    assignmentWarnings,
    projection: projectTwelveMonthIncome(projectionRows, nyYmd(new Date())),
  };
}
