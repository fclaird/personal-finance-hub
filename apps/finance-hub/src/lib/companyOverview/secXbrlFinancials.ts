import type { SecFact } from "@/lib/screener/secTtm";
import { EPS_CONCEPTS, REVENUE_CONCEPTS } from "@/lib/screener/secTtm";

export const XBRL_PARSER_VERSION = 2;
export const ANNUAL_PERIOD_LIMIT = 8;
export const QUARTERLY_PERIOD_LIMIT = 12;

export const COST_OF_REVENUE_CONCEPTS = [
  "CostOfRevenue",
  "CostOfGoodsAndServicesSold",
  "CostOfGoodsSold",
  "CostOfServices",
] as const;

export const GROSS_PROFIT_CONCEPTS = ["GrossProfit"] as const;

export const OPERATING_INCOME_CONCEPTS = [
  "OperatingIncomeLoss",
  "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
] as const;

export const NET_INCOME_CONCEPTS = [
  "NetIncomeLoss",
  "ProfitLoss",
  "NetIncomeLossAvailableToCommonStockholdersBasic",
] as const;

export const OCF_CONCEPTS = [
  "NetCashProvidedByUsedInOperatingActivities",
  "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
] as const;

export const CAPEX_CONCEPTS = [
  "PaymentsToAcquirePropertyPlantAndEquipment",
  "PaymentsToAcquireProductiveAssets",
  "PaymentsForCapitalImprovements",
] as const;

export const CASH_COMBINED_CONCEPTS = ["CashCashEquivalentsAndShortTermInvestments"] as const;
export const CASH_CONCEPTS = [
  "CashAndCashEquivalentsAtCarryingValue",
  "Cash",
  "CashAndCashEquivalentsAtCarryingValueIncludingDiscontinuedOperations",
] as const;
export const SHORT_TERM_INVESTMENT_CONCEPTS = [
  "ShortTermInvestments",
  "MarketableSecuritiesCurrent",
  "AvailableForSaleSecuritiesDebtSecuritiesCurrent",
] as const;

export const DEBT_TOTAL_CONCEPTS = ["DebtAndCapitalLeaseObligations"] as const;
export const DEBT_CURRENT_CONCEPTS = [
  "LongTermDebtCurrent",
  "DebtCurrent",
  "ShortTermBorrowings",
  "CommercialPaper",
] as const;
export const DEBT_NONCURRENT_CONCEPTS = ["LongTermDebtNoncurrent", "LongTermDebt"] as const;
export const FINANCE_LEASE_CONCEPTS = [
  "FinanceLeaseLiability",
  "CapitalLeaseObligations",
] as const;
export const FINANCE_LEASE_CURRENT_CONCEPTS = [
  "FinanceLeaseLiabilityCurrent",
  "CapitalLeaseObligationsCurrent",
] as const;
export const FINANCE_LEASE_NONCURRENT_CONCEPTS = [
  "FinanceLeaseLiabilityNoncurrent",
  "CapitalLeaseObligationsNoncurrent",
] as const;
export const OPERATING_LEASE_CONCEPTS = ["OperatingLeaseLiability"] as const;
export const OPERATING_LEASE_CURRENT_CONCEPTS = ["OperatingLeaseLiabilityCurrent"] as const;
export const OPERATING_LEASE_NONCURRENT_CONCEPTS = ["OperatingLeaseLiabilityNoncurrent"] as const;

const DURATION_FORMS = new Set(["10-K", "10-K/A", "10-Q", "10-Q/A", "20-F", "20-F/A", "40-F", "40-F/A"]);

export type FinancialPeriod = {
  periodEnd: string;
  fy: number | null;
  fp: string | null;
  label: string;
  form: string | null;
  revenue: number | null;
  costOfRevenue: number | null;
  grossProfit: number | null;
  operatingIncome: number | null;
  netIncome: number | null;
  netMarginPct: number | null;
  totalDebt: number | null;
  cash: number | null;
  operatingCashFlow: number | null;
  capex: number | null;
  freeCashFlow: number | null;
  dilutedEps: number | null;
};

export type ParsedXbrlFinancials = {
  cik: string | null;
  entityName: string | null;
  annual: FinancialPeriod[];
  quarterly: FinancialPeriod[];
};

type CompanyFacts = {
  cik?: number | string;
  entityName?: string;
  facts?: {
    "us-gaap"?: Record<string, { units?: Record<string, SecFact[]> }>;
  };
};

type DurationKind = "annual" | "quarterly";

function daysBetween(start: string, end: string): number {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  return Math.round((b - a) / 86_400_000);
}

function finiteVal(fact: SecFact): number | null {
  return typeof fact.val === "number" && Number.isFinite(fact.val) ? fact.val : null;
}

function preferFact(prev: SecFact, next: SecFact): SecFact {
  const prevFrame = prev.frame ? 1 : 0;
  const nextFrame = next.frame ? 1 : 0;
  if (nextFrame !== prevFrame) return nextFrame > prevFrame ? next : prev;
  const prevFiled = prev.filed ?? "";
  const nextFiled = next.filed ?? "";
  if (nextFiled !== prevFiled) return nextFiled > prevFiled ? next : prev;
  return prev;
}

/** Deduplicate duration facts that share the same start/end, keeping the latest framed filing. */
export function dedupeDurationFacts(facts: readonly SecFact[]): SecFact[] {
  const best = new Map<string, SecFact>();
  for (const fact of facts) {
    if (!fact.start || !fact.end || finiteVal(fact) == null) continue;
    if (fact.form && !DURATION_FORMS.has(fact.form)) continue;
    if (!Number.isFinite(daysBetween(fact.start, fact.end))) continue;
    const key = `${fact.start}|${fact.end}`;
    const prev = best.get(key);
    best.set(key, prev ? preferFact(prev, fact) : fact);
  }
  return [...best.values()];
}

/** Deduplicate instant (balance-sheet) facts by period end. */
export function dedupeInstantFacts(facts: readonly SecFact[]): SecFact[] {
  const best = new Map<string, SecFact>();
  for (const fact of facts) {
    const end = (fact.end ?? fact.filed ?? "").slice(0, 10);
    if (!end || finiteVal(fact) == null) continue;
    if (fact.start && fact.end && fact.start !== fact.end) {
      const days = daysBetween(fact.start, fact.end);
      if (Number.isFinite(days) && days > 5) continue;
    }
    if (fact.form && !DURATION_FORMS.has(fact.form) && fact.form !== "10-K" && fact.form !== "10-Q") continue;
    const prev = best.get(end);
    best.set(end, prev ? preferFact(prev, fact) : fact);
  }
  return [...best.values()];
}

function durationKind(fact: SecFact): DurationKind | null {
  if (!fact.start || !fact.end) return null;
  const days = daysBetween(fact.start, fact.end);
  if (!Number.isFinite(days)) return null;
  if (days >= 340 && days <= 380) return "annual";
  if (days >= 75 && days <= 110) return "quarterly";
  return null;
}

function gaapUnits(payload: unknown, concept: string, unitPrefix: string): SecFact[] {
  const root = payload as CompanyFacts;
  const units = root?.facts?.["us-gaap"]?.[concept]?.units;
  if (!units) return [];
  const unitKey =
    Object.keys(units).find((key) => key === unitPrefix || key.startsWith(unitPrefix)) ??
    Object.keys(units).find((key) => key.startsWith("USD")) ??
    Object.keys(units)[0];
  if (!unitKey) return [];
  return units[unitKey] ?? [];
}

function durationFactsForConcept(payload: unknown, concept: string, unitPrefix: string): SecFact[] {
  return dedupeDurationFacts(gaapUnits(payload, concept, unitPrefix));
}

function instantFactsForConcept(payload: unknown, concept: string): SecFact[] {
  return dedupeInstantFacts(gaapUnits(payload, concept, "USD"));
}

/**
 * For each period, take the first concept that reports a value.
 * Later concepts fill gaps when a company switched tags (for example Revenues → ASC 606).
 */
export function pickDurationSeries(
  payload: unknown,
  concepts: readonly string[],
  kind: DurationKind,
  unitPrefix = "USD",
): Map<string, { val: number; fact: SecFact; concept: string }> {
  const out = new Map<string, { val: number; fact: SecFact; concept: string }>();
  for (const concept of concepts) {
    for (const fact of durationFactsForConcept(payload, concept, unitPrefix)) {
      if (durationKind(fact) !== kind) continue;
      const end = fact.end!.slice(0, 10);
      if (out.has(end)) continue;
      const val = finiteVal(fact);
      if (val == null) continue;
      out.set(end, { val, fact, concept });
    }
  }
  return out;
}

function instantNear(
  facts: readonly SecFact[],
  targetEnd: string,
  windowDays = 10,
): number | null {
  const target = Date.parse(`${targetEnd}T00:00:00Z`);
  if (!Number.isFinite(target)) return null;
  let best: { val: number; gap: number } | null = null;
  for (const fact of facts) {
    const end = (fact.end ?? "").slice(0, 10);
    const val = finiteVal(fact);
    if (!end || val == null) continue;
    const t = Date.parse(`${end}T00:00:00Z`);
    if (!Number.isFinite(t)) continue;
    const gap = Math.abs(t - target) / 86_400_000;
    if (gap > windowDays) continue;
    if (!best || gap < best.gap) best = { val, gap };
  }
  return best?.val ?? null;
}

function firstInstant(payload: unknown, concepts: readonly string[], periodEnd: string): number | null {
  for (const concept of concepts) {
    const val = instantNear(instantFactsForConcept(payload, concept), periodEnd);
    if (val != null) return val;
  }
  return null;
}

function cashAt(payload: unknown, periodEnd: string): number | null {
  const combined = firstInstant(payload, CASH_COMBINED_CONCEPTS, periodEnd);
  if (combined != null) return combined;
  const cash = firstInstant(payload, CASH_CONCEPTS, periodEnd);
  if (cash == null) return null;
  const sti = firstInstant(payload, SHORT_TERM_INVESTMENT_CONCEPTS, periodEnd);
  return sti != null ? cash + sti : cash;
}

function leaseAt(payload: unknown, periodEnd: string): number | null {
  const financeTotal = firstInstant(payload, FINANCE_LEASE_CONCEPTS, periodEnd);
  const financeCurrent = firstInstant(payload, FINANCE_LEASE_CURRENT_CONCEPTS, periodEnd);
  const financeNoncurrent = firstInstant(payload, FINANCE_LEASE_NONCURRENT_CONCEPTS, periodEnd);
  const finance =
    financeTotal ??
    (financeCurrent != null || financeNoncurrent != null ? (financeCurrent ?? 0) + (financeNoncurrent ?? 0) : null);
  const operatingTotal = firstInstant(payload, OPERATING_LEASE_CONCEPTS, periodEnd);
  const operatingCurrent = firstInstant(payload, OPERATING_LEASE_CURRENT_CONCEPTS, periodEnd);
  const operatingNoncurrent = firstInstant(payload, OPERATING_LEASE_NONCURRENT_CONCEPTS, periodEnd);
  const operating =
    operatingTotal ??
    (operatingCurrent != null || operatingNoncurrent != null
      ? (operatingCurrent ?? 0) + (operatingNoncurrent ?? 0)
      : null);
  if (finance == null && operating == null) return null;
  return (finance ?? 0) + (operating ?? 0);
}

function totalDebtAt(payload: unknown, periodEnd: string): number | null {
  const taggedTotal = firstInstant(payload, DEBT_TOTAL_CONCEPTS, periodEnd);
  if (taggedTotal != null) return taggedTotal;
  const current = firstInstant(payload, DEBT_CURRENT_CONCEPTS, periodEnd);
  const noncurrentPreferred = firstInstant(payload, ["LongTermDebtNoncurrent"], periodEnd);
  const noncurrent = noncurrentPreferred ?? firstInstant(payload, DEBT_NONCURRENT_CONCEPTS, periodEnd);
  const leases = leaseAt(payload, periodEnd);
  if (current == null && noncurrent == null && leases == null) return null;
  return (current ?? 0) + (noncurrent ?? 0) + (leases ?? 0);
}

function periodEndYear(periodEnd: string): number | null {
  const year = Number(periodEnd.slice(0, 4));
  return Number.isFinite(year) ? year : null;
}

/**
 * SEC `fy`/`fp` describe the filing, not comparative periods inside that filing.
 * Trust fy when it matches the period-end year. Also trust fy = endYear+1 for
 * Q1 facts that end in Oct–Dec, which is how off-calendar fiscal years report.
 */
function trustedFilingFy(fact: SecFact | undefined, periodEnd: string): number | null {
  if (fact?.fy == null || !Number.isFinite(fact.fy)) return null;
  const fy = Math.trunc(fact.fy);
  const year = periodEndYear(periodEnd);
  if (year == null) return fy;
  if (fy === year) return fy;
  const fp = (fact.fp ?? "").toUpperCase();
  const month = Number(periodEnd.slice(5, 7));
  if (fy === year + 1 && fp === "Q1" && Number.isFinite(month) && month >= 10) return fy;
  return null;
}

function fyFromFact(fact: SecFact | undefined, periodEnd: string): number | null {
  return trustedFilingFy(fact, periodEnd) ?? periodEndYear(periodEnd);
}

function quarterFromFact(fact: SecFact | undefined, periodEnd: string): string | null {
  const fp = (fact?.fp ?? "").toUpperCase();
  if (trustedFilingFy(fact, periodEnd) != null && (fp === "Q1" || fp === "Q2" || fp === "Q3" || fp === "Q4")) {
    return fp;
  }
  const month = Number(periodEnd.slice(5, 7));
  if (!Number.isFinite(month)) return null;
  if (month <= 3) return "Q1";
  if (month <= 6) return "Q2";
  if (month <= 9) return "Q3";
  return "Q4";
}

function periodLabel(kind: DurationKind, fy: number | null, fp: string | null, periodEnd: string): string {
  if (kind === "annual") return fy != null ? `FY ${fy}` : periodEnd;
  if (fp && fy != null) return `${fp} ${fy}`;
  return periodEnd;
}

function netMarginPct(netIncome: number | null, revenue: number | null): number | null {
  if (netIncome == null || revenue == null || revenue === 0) return null;
  return (netIncome / revenue) * 100;
}

function freeCashFlow(ocf: number | null, capex: number | null): number | null {
  if (ocf == null || capex == null) return null;
  return ocf - Math.abs(capex);
}

function derivedGrossProfit(gross: number | null, revenue: number | null, cost: number | null): number | null {
  if (gross != null) return gross;
  if (revenue == null || cost == null) return null;
  return revenue - cost;
}

type PeriodSeed = {
  periodEnd: string;
  fact: SecFact;
};

function collectPeriodEnds(
  seriesMaps: Array<Map<string, { val: number; fact: SecFact; concept: string }>>,
): PeriodSeed[] {
  const byEnd = new Map<string, SecFact>();
  for (const map of seriesMaps) {
    for (const [end, row] of map) {
      const prev = byEnd.get(end);
      byEnd.set(end, prev ? preferFact(prev, row.fact) : row.fact);
    }
  }
  return [...byEnd.entries()]
    .map(([periodEnd, fact]) => ({ periodEnd, fact }))
    .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
}

function valueAt(
  map: Map<string, { val: number; fact: SecFact; concept: string }>,
  periodEnd: string,
): number | null {
  return map.get(periodEnd)?.val ?? null;
}

function buildPeriods(payload: unknown, kind: DurationKind, limit: number): FinancialPeriod[] {
  const periods = buildPeriodsWithoutQ4(payload, kind, kind === "quarterly" ? 24 : limit);
  const filled = kind === "quarterly" ? reconstructMissingQ4(periods, payload) : periods;
  return filled.slice(-limit);
}

/**
 * 10-K filings often omit a standalone Q4 duration. When FY and Q1–Q3 are all
 * reported, Q4 flow items are FY − (Q1+Q2+Q3). EPS is left null because share
 * counts are not additive. Missing inputs stay missing.
 */
export function reconstructMissingQ4(quarterly: FinancialPeriod[], payload: unknown): FinancialPeriod[] {
  const annual = buildAnnualLookup(payload);
  const byFy = new Map<number, FinancialPeriod[]>();
  for (const row of quarterly) {
    if (row.fy == null) continue;
    const list = byFy.get(row.fy) ?? [];
    list.push(row);
    byFy.set(row.fy, list);
  }
  const extra: FinancialPeriod[] = [];
  for (const [fy, rows] of byFy) {
    if (rows.some((row) => row.fp === "Q4")) continue;
    const q1 = rows.find((row) => row.fp === "Q1");
    const q2 = rows.find((row) => row.fp === "Q2");
    const q3 = rows.find((row) => row.fp === "Q3");
    const fyRow = annual.get(fy);
    if (!q1 || !q2 || !q3 || !fyRow) continue;
    extra.push({
      periodEnd: fyRow.periodEnd,
      fy,
      fp: "Q4",
      label: `Q4 ${fy}`,
      form: fyRow.form,
      revenue: subtractKnown(fyRow.revenue, q1.revenue, q2.revenue, q3.revenue),
      costOfRevenue: subtractKnown(fyRow.costOfRevenue, q1.costOfRevenue, q2.costOfRevenue, q3.costOfRevenue),
      grossProfit: subtractKnown(fyRow.grossProfit, q1.grossProfit, q2.grossProfit, q3.grossProfit),
      operatingIncome: subtractKnown(fyRow.operatingIncome, q1.operatingIncome, q2.operatingIncome, q3.operatingIncome),
      netIncome: subtractKnown(fyRow.netIncome, q1.netIncome, q2.netIncome, q3.netIncome),
      netMarginPct: null,
      totalDebt: fyRow.totalDebt,
      cash: fyRow.cash,
      operatingCashFlow: subtractKnown(
        fyRow.operatingCashFlow,
        q1.operatingCashFlow,
        q2.operatingCashFlow,
        q3.operatingCashFlow,
      ),
      capex: subtractKnown(fyRow.capex, q1.capex, q2.capex, q3.capex),
      freeCashFlow: null,
      dilutedEps: null,
    });
    const added = extra[extra.length - 1]!;
    added.netMarginPct = netMarginPct(added.netIncome, added.revenue);
    added.freeCashFlow = freeCashFlow(added.operatingCashFlow, added.capex);
    if (added.grossProfit == null) {
      added.grossProfit = derivedGrossProfit(null, added.revenue, added.costOfRevenue);
    }
  }
  return [...quarterly, ...extra].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
}

function subtractKnown(
  fy: number | null,
  q1: number | null,
  q2: number | null,
  q3: number | null,
): number | null {
  if (fy == null || q1 == null || q2 == null || q3 == null) return null;
  return fy - q1 - q2 - q3;
}

function buildAnnualLookup(payload: unknown): Map<number, FinancialPeriod> {
  const annual = buildPeriodsWithoutQ4(payload, "annual", 16);
  const map = new Map<number, FinancialPeriod>();
  for (const row of annual) {
    if (row.fy != null) map.set(row.fy, row);
  }
  return map;
}

function buildPeriodsWithoutQ4(payload: unknown, kind: DurationKind, limit: number): FinancialPeriod[] {
  const revenue = pickDurationSeries(payload, REVENUE_CONCEPTS, kind);
  const cost = pickDurationSeries(payload, COST_OF_REVENUE_CONCEPTS, kind);
  const gross = pickDurationSeries(payload, GROSS_PROFIT_CONCEPTS, kind);
  const operating = pickDurationSeries(payload, OPERATING_INCOME_CONCEPTS, kind);
  const netIncome = pickDurationSeries(payload, NET_INCOME_CONCEPTS, kind);
  const ocf = pickDurationSeries(payload, OCF_CONCEPTS, kind);
  const capex = pickDurationSeries(payload, CAPEX_CONCEPTS, kind);
  const eps = pickDurationSeries(payload, EPS_CONCEPTS, kind, "USD/shares");
  const seeds = collectPeriodEnds([revenue, cost, gross, operating, netIncome, ocf, capex, eps]);
  return seeds
    .map(({ periodEnd, fact }) => {
      const fy = fyFromFact(fact, periodEnd);
      const fp = kind === "annual" ? "FY" : quarterFromFact(fact, periodEnd);
      const rev = valueAt(revenue, periodEnd);
      const cogs = valueAt(cost, periodEnd);
      const ni = valueAt(netIncome, periodEnd);
      const cashFlow = valueAt(ocf, periodEnd);
      const capexVal = valueAt(capex, periodEnd);
      return {
        periodEnd,
        fy,
        fp,
        label: periodLabel(kind, fy, fp, periodEnd),
        form: fact.form ?? null,
        revenue: rev,
        costOfRevenue: cogs,
        grossProfit: derivedGrossProfit(valueAt(gross, periodEnd), rev, cogs),
        operatingIncome: valueAt(operating, periodEnd),
        netIncome: ni,
        netMarginPct: netMarginPct(ni, rev),
        totalDebt: totalDebtAt(payload, periodEnd),
        cash: cashAt(payload, periodEnd),
        operatingCashFlow: cashFlow,
        capex: capexVal,
        freeCashFlow: freeCashFlow(cashFlow, capexVal),
        dilutedEps: valueAt(eps, periodEnd),
      };
    })
    .slice(-limit);
}

/** Parse SEC companyfacts JSON into annual and quarterly series. Missing tags stay null. */
export function parseCompanyFactsFinancials(payload: unknown): ParsedXbrlFinancials {
  const root = payload as CompanyFacts;
  const cikRaw = root?.cik;
  const cik =
    typeof cikRaw === "number" && Number.isFinite(cikRaw)
      ? String(Math.trunc(cikRaw)).padStart(10, "0")
      : typeof cikRaw === "string" && cikRaw.trim()
        ? cikRaw.replace(/\D/g, "").padStart(10, "0")
        : null;
  return {
    cik,
    entityName: typeof root?.entityName === "string" ? root.entityName : null,
    annual: buildPeriods(payload, "annual", ANNUAL_PERIOD_LIMIT),
    quarterly: buildPeriods(payload, "quarterly", QUARTERLY_PERIOD_LIMIT),
  };
}

export function emptyParsedFinancials(): ParsedXbrlFinancials {
  return { cik: null, entityName: null, annual: [], quarterly: [] };
}
