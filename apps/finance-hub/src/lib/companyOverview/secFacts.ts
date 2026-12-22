import {
  EPS_CONCEPTS,
  REVENUE_CONCEPTS,
  trailingFromCompanyFacts,
  trailingFromFacts,
  type SecFact,
} from "@/lib/screener/secTtm";

export const NET_INCOME_CONCEPTS = ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"] as const;
export const OCF_CONCEPTS = [
  "NetCashProvidedByUsedInOperatingActivities",
  "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
] as const;
export const CAPEX_CONCEPTS = [
  "PaymentsToAcquirePropertyPlantAndEquipment",
  "PaymentsToAcquireProductiveAssets",
] as const;

type CompanyFacts = {
  facts?: {
    "us-gaap"?: Record<string, { units?: Record<string, SecFact[]> }>;
    dei?: Record<string, { units?: Record<string, SecFact[]> }>;
  };
};

function latestInstant(facts: SecFact[]): SecFact | null {
  const usable = facts.filter(
    (fact) => typeof fact.val === "number" && Number.isFinite(fact.val) && fact.val > 0 && (fact.end || fact.filed),
  );
  usable.sort((a, b) => (b.end ?? b.filed ?? "").localeCompare(a.end ?? a.filed ?? ""));
  return usable[0] ?? null;
}

function instantNear(facts: SecFact[], targetEnd: string, windowDays = 80): SecFact | null {
  const target = Date.parse(`${targetEnd}T00:00:00Z`);
  if (!Number.isFinite(target)) return null;
  let best: { fact: SecFact; gap: number } | null = null;
  for (const fact of facts) {
    if (typeof fact.val !== "number" || !Number.isFinite(fact.val) || !(fact.val > 0)) continue;
    const end = fact.end ?? fact.filed;
    if (!end) continue;
    const t = Date.parse(`${end.slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(t)) continue;
    const gap = Math.abs(t - target) / 86_400_000;
    if (gap > windowDays) continue;
    if (!best || gap < best.gap) best = { fact, gap };
  }
  return best?.fact ?? null;
}

export function employeeHeadcountFromCompanyFacts(payload: unknown): {
  employees: number | null;
  employeesYearAgo: number | null;
} {
  const root = payload as CompanyFacts;
  const dei = root?.facts?.dei?.EntityNumberOfEmployees?.units;
  const unitKey = dei ? Object.keys(dei)[0] : null;
  const facts = unitKey && dei ? dei[unitKey] ?? [] : [];
  const latest = latestInstant(facts);
  if (!latest || latest.val == null) return { employees: null, employeesYearAgo: null };
  const end = (latest.end ?? latest.filed ?? "").slice(0, 10);
  const yearAgoTarget = end
    ? new Date(Date.parse(`${end}T12:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10)
    : null;
  const prior = yearAgoTarget ? instantNear(facts.filter((f) => f !== latest), yearAgoTarget) : null;
  return {
    employees: latest.val,
    employeesYearAgo: prior?.val ?? null,
  };
}

function ttmValue(payload: unknown, concepts: readonly string[]): number | null {
  const result = trailingFromCompanyFacts(payload, concepts);
  return result && Number.isFinite(result.value) ? result.value : null;
}

/** Trailing free cash flow = operating cash flow TTM − capex TTM, only when both TTM figures exist. */
export function freeCashFlowFromCompanyFacts(payload: unknown): number | null {
  const ocf = ttmValue(payload, OCF_CONCEPTS);
  const capex = ttmValue(payload, CAPEX_CONCEPTS);
  if (ocf == null || capex == null) return null;
  return ocf - Math.abs(capex);
}

export function secTtmFromCompanyFacts(payload: unknown): {
  revenueTtm: number | null;
  epsTtm: number | null;
  netIncomeTtm: number | null;
  freeCashFlow: number | null;
  employees: number | null;
  employeesYearAgo: number | null;
} {
  const employees = employeeHeadcountFromCompanyFacts(payload);
  return {
    revenueTtm: ttmValue(payload, REVENUE_CONCEPTS),
    epsTtm: ttmValue(payload, EPS_CONCEPTS),
    netIncomeTtm: ttmValue(payload, NET_INCOME_CONCEPTS),
    freeCashFlow: freeCashFlowFromCompanyFacts(payload),
    employees: employees.employees,
    employeesYearAgo: employees.employeesYearAgo,
  };
}

/** Exported for tests that want the raw trailing helper without companyfacts wrapping. */
export { trailingFromFacts };
