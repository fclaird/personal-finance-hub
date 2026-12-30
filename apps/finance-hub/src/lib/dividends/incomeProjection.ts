import { taxBucketFromAccount, type TaxBucket } from "@/lib/tax/taxScope";
import { holdingAnnualDivUsd } from "@/lib/dividends/holdingYieldPct";

export type IncomeProjectionRow = {
  accountIds: string[];
  accountBuckets: TaxBucket[];
  annualDivEst: number | null;
  shares: number | null;
  last: number | null;
  marketValue: number | null;
  divYield: number | null;
};

export type IncomeProjectionBars = {
  taxableAnnual: number;
  shelteredAnnual: number;
  months: Array<{ month: string; taxable: number; sheltered: number }>;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Split forward run-rate by tax bucket and spread it evenly across the next 12 months. */
export function projectTwelveMonthIncome(
  rows: Array<{
    annualUsd: number;
    taxBucket: TaxBucket;
  }>,
  startYmd: string,
): IncomeProjectionBars {
  let taxableAnnual = 0;
  let shelteredAnnual = 0;
  for (const row of rows) {
    if (!Number.isFinite(row.annualUsd) || row.annualUsd <= 0) continue;
    if (row.taxBucket === "taxable") taxableAnnual += row.annualUsd;
    else shelteredAnnual += row.annualUsd;
  }
  const year = Number(startYmd.slice(0, 4));
  const monthIndex = Number(startYmd.slice(5, 7)) - 1;
  const months: IncomeProjectionBars["months"] = [];
  for (let i = 0; i < 12; i++) {
    const idx = (monthIndex + i) % 12;
    const y = year + Math.floor((monthIndex + i) / 12);
    months.push({
      month: `${MONTHS[idx]} ${y}`,
      taxable: Math.round((taxableAnnual / 12) * 100) / 100,
      sheltered: Math.round((shelteredAnnual / 12) * 100) / 100,
    });
  }
  return {
    taxableAnnual: Math.round(taxableAnnual * 100) / 100,
    shelteredAnnual: Math.round(shelteredAnnual * 100) / 100,
    months,
  };
}

export function annualUsdForHolding(row: {
  annualDivEst: number | null;
  shares: number | null;
  last: number | null;
  marketValue: number | null;
  divYield: number | null;
}): number {
  return holdingAnnualDivUsd(row) ?? 0;
}

export function taxBucketForAccountIds(
  accountIds: string[],
  lookup: Map<string, { name: string; nickname: string | null; accountBucket: string | null }>,
): TaxBucket {
  let sawTaxable = false;
  let sawSheltered = false;
  for (const id of accountIds) {
    const meta = lookup.get(id);
    if (!meta) continue;
    const bucket = taxBucketFromAccount(meta.name, meta.nickname, meta.accountBucket);
    if (bucket === "taxable") sawTaxable = true;
    else sawSheltered = true;
  }
  if (sawTaxable && !sawSheltered) return "taxable";
  if (sawSheltered && !sawTaxable) return "tax_sheltered";
  return sawTaxable ? "taxable" : "tax_sheltered";
}
