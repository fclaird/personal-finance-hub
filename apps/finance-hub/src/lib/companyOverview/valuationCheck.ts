/** Deterministic 2-source capital-structure and valuation cross-check. No I/O. */

import { formatMaybeUsdCompact } from "@/lib/companyOverview/format";
import { parseCompanyFactsFinancials } from "@/lib/companyOverview/secXbrlFinancials";
import type { SecFact } from "@/lib/screener/secTtm";

export const VALUATION_CHECK_PARSER_VERSION = 2;
export const MARKET_CAP_DIVERGENCE_THRESHOLD = 0.1;
export const ENTERPRISE_VALUE_DIVERGENCE_THRESHOLD = 0.1;
export const SHARE_COUNT_DIVERGENCE_THRESHOLD = 0.1;
export const CAPITAL_STRUCTURE_PCT_THRESHOLD = 0.15;
export const CAPITAL_STRUCTURE_DOLLAR_THRESHOLD = 50_000_000;

export const VALUATION_MISMATCH_HEADLINE = "Valuation / Share-Count Mismatch Detected";
export const DUAL_CLASS_EXPLANATION =
  "Yahoo's Market Cap likely counts only one share class while Enterprise Value includes noncontrolling interest / Class B units or preferred equity.";

export type ValuationSourceId = "yahoo" | "fmp" | "sec";
export type ValuationSourceStatus = "ok" | "missing" | "unavailable";
export type ValuationFlagId =
  | "market_cap_source_divergence"
  | "enterprise_value_source_divergence"
  | "share_count_source_divergence"
  | "capital_structure_mismatch";

export type ValuationRecommendationConfidence = "high" | "reconciled" | "medium" | "low";

export type ValuationRecommendation = {
  recommendedMarketCap: number | null;
  recommendedEnterpriseValue: number | null;
  marketCapBasis: string;
  enterpriseValueBasis: string;
  confidence: ValuationRecommendationConfidence;
  solutionHeadline: string;
  guidance: string;
  matchingSources: string[];
  outlierSource: string | null;
};

export type LiveEnterpriseValueCheck = {
  yahooEv: number | null;
  fmpSecLiveEv: number | null;
  yahooSecLiveEv: number | null;
  fmpAnnualEv: number | null;
  netDebtUsed: number | null;
  netDebtSource: ValuationSourceId | null;
  noncontrollingInterest: number | null;
  pair: ValuationPairCheck;
};

export type ValuationSourceSnapshot = {
  id: ValuationSourceId;
  status: ValuationSourceStatus;
  marketCap: number | null;
  enterpriseValue: number | null;
  sharesOutstanding: number | null;
  totalDebt: number | null;
  cash: number | null;
  netDebt: number | null;
  noncontrollingInterest: number | null;
  detail: string | null;
};

export type ValuationPairCheck = {
  leftSource: ValuationSourceId;
  rightSource: ValuationSourceId;
  leftValue: number | null;
  rightValue: number | null;
  divergencePct: number | null;
  thresholdPct: number;
  flagged: boolean;
  comparable: boolean;
};

export type CapitalStructureCheck = {
  impliedEvMinusMarketCap: number | null;
  netDebt: number | null;
  netDebtSource: ValuationSourceId | null;
  gap: number | null;
  gapPctOfMax: number | null;
  dollarThreshold: number;
  pctThreshold: number;
  flagged: boolean;
  comparable: boolean;
};

export type ValuationCheckPayload = {
  hasWarning: boolean;
  verified: boolean;
  headline: string | null;
  explanation: string | null;
  flags: ValuationFlagId[];
  sourcesChecked: ValuationSourceSnapshot[];
  sourcesMatched: string[];
  sourcesDiverged: string[];
  marketCap: ValuationPairCheck;
  enterpriseValue: ValuationPairCheck;
  sharesOutstanding: ValuationPairCheck;
  capitalStructure: CapitalStructureCheck;
  liveEnterpriseValue: LiveEnterpriseValueCheck;
  recommendation: ValuationRecommendation;
  fetchedAt: string | null;
  cache: boolean;
  stale: boolean;
};

export type YahooValuationSlice = {
  marketCap: number | null;
  enterpriseValue: number | null;
  sharesOutstanding: number | null;
  totalDebt: number | null;
  totalCash: number | null;
};

export type FmpValuationSlice = {
  marketCap: number | null;
  enterpriseValue: number | null;
  sharesOutstanding: number | null;
  totalDebt: number | null;
  cash: number | null;
};

export type SecValuationSlice = {
  totalDebt: number | null;
  cash: number | null;
  netDebt: number | null;
  sharesOutstanding: number | null;
  noncontrollingInterest: number | null;
  periodEnd: string | null;
};

type CompanyFacts = {
  facts?: {
    "us-gaap"?: Record<string, { units?: Record<string, SecFact[]> }>;
    dei?: Record<string, { units?: Record<string, SecFact[]> }>;
  };
};

const NCI_CONCEPTS = [
  "RedeemableNoncontrollingInterestEquityCarryingAmount",
  "MinorityInterest",
  "NoncontrollingInterestInConsolidatedEntity",
  "NoncontrollingInterests",
] as const;

const SEC_SHARE_CONCEPTS: Array<{ ns: "dei" | "us-gaap"; concept: string }> = [
  { ns: "dei", concept: "EntityCommonStockSharesOutstanding" },
  { ns: "us-gaap", concept: "CommonStockSharesOutstanding" },
  { ns: "us-gaap", concept: "CommonUnitOutstanding" },
  { ns: "us-gaap", concept: "WeightedAverageNumberOfDilutedSharesOutstanding" },
];

function finite(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function positive(value: unknown): number | null {
  const n = finite(value);
  return n != null && n > 0 ? n : null;
}

export function netDebtOf(totalDebt: number | null, cash: number | null): number | null {
  if (totalDebt == null || cash == null) return null;
  if (!Number.isFinite(totalDebt) || !Number.isFinite(cash)) return null;
  return totalDebt - cash;
}

export function relativeDivergence(a: number | null, b: number | null): number | null {
  if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const denom = Math.max(Math.abs(a), Math.abs(b));
  if (denom === 0) return 0;
  return Math.abs(a - b) / denom;
}

function pairCheck(
  leftSource: ValuationSourceId,
  rightSource: ValuationSourceId,
  leftValue: number | null,
  rightValue: number | null,
  thresholdPct: number,
): ValuationPairCheck {
  const divergencePct = relativeDivergence(leftValue, rightValue);
  const comparable = divergencePct != null;
  return {
    leftSource,
    rightSource,
    leftValue,
    rightValue,
    divergencePct,
    thresholdPct,
    comparable,
    flagged: comparable && divergencePct > thresholdPct,
  };
}

function latestInstant(facts: readonly SecFact[]): SecFact | null {
  const usable = facts.filter((fact) => finite(fact.val) != null && (fact.end || fact.filed));
  usable.sort((a, b) => (b.end ?? b.filed ?? "").localeCompare(a.end ?? a.filed ?? ""));
  return usable[0] ?? null;
}

function factsFor(payload: unknown, ns: "dei" | "us-gaap", concept: string, unitHint?: string): SecFact[] {
  const root = payload as CompanyFacts;
  const units = root?.facts?.[ns]?.[concept]?.units;
  if (!units) return [];
  const unitKey =
    (unitHint ? Object.keys(units).find((key) => key === unitHint || key.startsWith(unitHint)) : null) ??
    Object.keys(units).find((key) => key.startsWith("USD")) ??
    Object.keys(units)[0];
  if (!unitKey) return [];
  return units[unitKey] ?? [];
}

function latestConceptValue(
  payload: unknown,
  ns: "dei" | "us-gaap",
  concept: string,
  unitHint?: string,
): number | null {
  const latest = latestInstant(factsFor(payload, ns, concept, unitHint));
  return latest ? finite(latest.val) : null;
}

function latestPeriodBalance(payload: unknown): {
  cash: number | null;
  totalDebt: number | null;
  periodEnd: string | null;
} {
  const parsed = parseCompanyFactsFinancials(payload);
  const rows = [...parsed.quarterly, ...parsed.annual].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i]!;
    if (row.cash != null || row.totalDebt != null) {
      return { cash: row.cash, totalDebt: row.totalDebt, periodEnd: row.periodEnd };
    }
  }
  return { cash: null, totalDebt: null, periodEnd: null };
}

function plausibleShareCount(value: number | null, yahooShares: number | null): number | null {
  if (value == null || !(value > 0)) return null;
  if (yahooShares != null && yahooShares > 0 && value < yahooShares * 0.01) return null;
  return value;
}

/** Latest SEC cash, debt, net debt, share count, and noncontrolling interest. Missing tags stay null. */
export function secValuationFromCompanyFacts(payload: unknown, yahooShares: number | null = null): SecValuationSlice {
  const balance = latestPeriodBalance(payload);
  let shares: number | null = null;
  for (const item of SEC_SHARE_CONCEPTS) {
    const raw = latestConceptValue(payload, item.ns, item.concept, item.ns === "dei" ? "shares" : "shares");
    const next = plausibleShareCount(raw, yahooShares);
    if (next != null) {
      shares = next;
      break;
    }
  }
  let nci: number | null = null;
  for (const concept of NCI_CONCEPTS) {
    const val = latestConceptValue(payload, "us-gaap", concept, "USD");
    if (val != null) {
      nci = val;
      if (val !== 0) break;
    }
  }
  return {
    cash: balance.cash,
    totalDebt: balance.totalDebt,
    netDebt: netDebtOf(balance.totalDebt, balance.cash),
    sharesOutstanding: shares,
    noncontrollingInterest: nci,
    periodEnd: balance.periodEnd,
  };
}

function firstRow(payload: unknown): Record<string, unknown> | null {
  if (Array.isArray(payload)) {
    const row = payload[0];
    return row && typeof row === "object" ? (row as Record<string, unknown>) : null;
  }
  if (payload && typeof payload === "object") return payload as Record<string, unknown>;
  return null;
}

function latestDatedRow(payload: unknown): Record<string, unknown> | null {
  if (!Array.isArray(payload) || payload.length === 0) return firstRow(payload);
  const rows = payload.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object");
  rows.sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
  return rows[0] ?? null;
}

export function parseFmpProfileValuation(payload: unknown): Pick<FmpValuationSlice, "marketCap"> {
  const row = firstRow(payload);
  return { marketCap: positive(row?.marketCap) ?? positive(row?.mktCap) };
}

export function parseFmpEnterpriseValues(payload: unknown): FmpValuationSlice {
  const row = latestDatedRow(payload);
  const cash = finite(row?.minusCashAndCashEquivalents) ?? finite(row?.cashAndCashEquivalents);
  const totalDebt = finite(row?.addTotalDebt) ?? finite(row?.totalDebt);
  return {
    marketCap: positive(row?.marketCapitalization) ?? positive(row?.marketCap),
    enterpriseValue: finite(row?.enterpriseValue),
    sharesOutstanding: positive(row?.numberOfShares),
    totalDebt,
    cash: cash != null ? Math.abs(cash) : null,
  };
}

export function parseFmpSharesFloat(payload: unknown): number | null {
  const row = firstRow(payload);
  return positive(row?.outstandingShares) ?? positive(row?.sharesOutstanding);
}

export function mergeFmpValuation(
  profile: unknown,
  enterprise: unknown,
  sharesFloat: unknown,
): FmpValuationSlice {
  const fromProfile = parseFmpProfileValuation(profile);
  const fromEv = parseFmpEnterpriseValues(enterprise);
  return {
    marketCap: fromProfile.marketCap ?? fromEv.marketCap,
    enterpriseValue: fromEv.enterpriseValue,
    sharesOutstanding: fromEv.sharesOutstanding ?? parseFmpSharesFloat(sharesFloat),
    totalDebt: fromEv.totalDebt,
    cash: fromEv.cash,
  };
}

export function emptySource(id: ValuationSourceId, status: ValuationSourceStatus, detail: string | null): ValuationSourceSnapshot {
  return {
    id,
    status,
    marketCap: null,
    enterpriseValue: null,
    sharesOutstanding: null,
    totalDebt: null,
    cash: null,
    netDebt: null,
    noncontrollingInterest: null,
    detail,
  };
}

export function yahooSourceFromSlice(slice: YahooValuationSlice | null, detail: string | null = null): ValuationSourceSnapshot {
  if (!slice) return emptySource("yahoo", "unavailable", detail ?? "Yahoo Finance unavailable");
  const netDebt = netDebtOf(slice.totalDebt, slice.totalCash);
  const hasAny =
    slice.marketCap != null || slice.enterpriseValue != null || slice.sharesOutstanding != null || netDebt != null;
  return {
    id: "yahoo",
    status: hasAny ? "ok" : "missing",
    marketCap: slice.marketCap,
    enterpriseValue: slice.enterpriseValue,
    sharesOutstanding: slice.sharesOutstanding,
    totalDebt: slice.totalDebt,
    cash: slice.totalCash,
    netDebt,
    noncontrollingInterest: null,
    detail: hasAny ? detail : detail ?? "Yahoo Finance returned no valuation fields",
  };
}

export function fmpSourceFromSlice(
  slice: FmpValuationSlice | null,
  status: ValuationSourceStatus,
  detail: string | null,
): ValuationSourceSnapshot {
  if (!slice || status !== "ok") return emptySource("fmp", status, detail);
  const netDebt = netDebtOf(slice.totalDebt, slice.cash);
  const hasAny =
    slice.marketCap != null || slice.enterpriseValue != null || slice.sharesOutstanding != null || netDebt != null;
  return {
    id: "fmp",
    status: hasAny ? "ok" : "missing",
    marketCap: slice.marketCap,
    enterpriseValue: slice.enterpriseValue,
    sharesOutstanding: slice.sharesOutstanding,
    totalDebt: slice.totalDebt,
    cash: slice.cash,
    netDebt,
    noncontrollingInterest: null,
    detail: hasAny ? detail : detail ?? "FMP returned no valuation fields",
  };
}

export function secSourceFromSlice(
  slice: SecValuationSlice | null,
  status: ValuationSourceStatus,
  detail: string | null,
): ValuationSourceSnapshot {
  if (!slice || status !== "ok") return emptySource("sec", status, detail);
  const hasAny =
    slice.netDebt != null || slice.sharesOutstanding != null || slice.noncontrollingInterest != null || slice.cash != null;
  return {
    id: "sec",
    status: hasAny ? "ok" : "missing",
    marketCap: null,
    enterpriseValue: null,
    sharesOutstanding: slice.sharesOutstanding,
    totalDebt: slice.totalDebt,
    cash: slice.cash,
    netDebt: slice.netDebt,
    noncontrollingInterest: slice.noncontrollingInterest,
    detail: hasAny ? detail : detail ?? "SEC EDGAR returned no capital-structure fields",
  };
}

function pickNetDebt(sources: ValuationSourceSnapshot[]): { value: number | null; source: ValuationSourceId | null } {
  for (const id of ["sec", "yahoo", "fmp"] as const) {
    const row = sources.find((item) => item.id === id);
    if (row?.netDebt != null) return { value: row.netDebt, source: id };
  }
  return { value: null, source: null };
}

function capitalStructureCheck(
  yahoo: ValuationSourceSnapshot,
  sources: ValuationSourceSnapshot[],
): CapitalStructureCheck {
  const implied =
    yahoo.enterpriseValue != null && yahoo.marketCap != null ? yahoo.enterpriseValue - yahoo.marketCap : null;
  const picked = pickNetDebt(sources);
  const scale =
    yahoo.marketCap != null && yahoo.enterpriseValue != null
      ? Math.max(Math.abs(yahoo.marketCap), Math.abs(yahoo.enterpriseValue))
      : null;
  const gap = implied != null && picked.value != null ? implied - picked.value : null;
  const gapPctOfMax = gap != null && scale != null && scale > 0 ? Math.abs(gap) / scale : null;
  const comparable = gap != null && gapPctOfMax != null;
  const flagged =
    comparable &&
    Math.abs(gap!) > CAPITAL_STRUCTURE_DOLLAR_THRESHOLD &&
    gapPctOfMax! > CAPITAL_STRUCTURE_PCT_THRESHOLD;
  return {
    impliedEvMinusMarketCap: implied,
    netDebt: picked.value,
    netDebtSource: picked.source,
    gap,
    gapPctOfMax,
    dollarThreshold: CAPITAL_STRUCTURE_DOLLAR_THRESHOLD,
    pctThreshold: CAPITAL_STRUCTURE_PCT_THRESHOLD,
    comparable,
    flagged,
  };
}

function sourceLabel(id: ValuationSourceId): string {
  if (id === "yahoo") return "Yahoo Finance";
  if (id === "fmp") return "FMP";
  return "SEC EDGAR";
}

function explanationFor(flags: ValuationFlagId[], capital: CapitalStructureCheck): string | null {
  if (flags.length === 0) return null;
  const parts: string[] = [];
  if (flags.includes("capital_structure_mismatch")) parts.push(DUAL_CLASS_EXPLANATION);
  if (flags.includes("market_cap_source_divergence")) {
    parts.push("Yahoo Finance and FMP market caps differ by more than 10%, so multiples built on Market Cap are not comparable until the share-count basis is confirmed.");
  }
  if (flags.includes("enterprise_value_source_divergence")) {
    parts.push("Yahoo Finance live Enterprise Value and FMP Market Cap + SEC net debt differ by more than 10%.");
  }
  if (flags.includes("share_count_source_divergence")) {
    parts.push("Yahoo Finance and FMP shares outstanding differ by more than 10%.");
  }
  if (capital.flagged && capital.netDebtSource) {
    parts.push(
      `Implied EV − Market Cap does not reconcile to ${sourceLabel(capital.netDebtSource)} net debt.`,
    );
  }
  return parts.join(" ");
}

function liveEnterpriseValue(
  marketCap: number | null,
  netDebt: number | null,
  noncontrollingInterest: number | null,
): number | null {
  if (marketCap == null || netDebt == null) return null;
  if (!Number.isFinite(marketCap) || !Number.isFinite(netDebt)) return null;
  const nci = noncontrollingInterest != null && Number.isFinite(noncontrollingInterest) ? noncontrollingInterest : 0;
  return marketCap + netDebt + nci;
}

function pickLiveNetDebt(
  sec: ValuationSourceSnapshot,
  fmp: ValuationSourceSnapshot,
): { value: number | null; source: ValuationSourceId | null } {
  if (sec.netDebt != null) return { value: sec.netDebt, source: "sec" };
  if (fmp.netDebt != null) return { value: fmp.netDebt, source: "fmp" };
  return { value: null, source: null };
}

function withinThreshold(a: number | null, b: number | null, threshold = MARKET_CAP_DIVERGENCE_THRESHOLD): boolean {
  const div = relativeDivergence(a, b);
  return div != null && div <= threshold;
}

function averageOf(a: number | null, b: number | null): number | null {
  if (a != null && b != null) return (a + b) / 2;
  return a ?? b;
}

function yahooPrice(yahoo: ValuationSourceSnapshot): number | null {
  if (yahoo.marketCap == null || yahoo.sharesOutstanding == null || !(yahoo.sharesOutstanding > 0)) return null;
  return yahoo.marketCap / yahoo.sharesOutstanding;
}

function secImpliedMarketCap(yahoo: ValuationSourceSnapshot, sec: ValuationSourceSnapshot): number | null {
  const price = yahooPrice(yahoo);
  if (price == null || sec.sharesOutstanding == null || !(sec.sharesOutstanding > 0)) return null;
  return price * sec.sharesOutstanding;
}

type NamedSignal = { id: string; label: string; value: number | null };

type TwoOfThreeMatch = {
  left: NamedSignal;
  right: NamedSignal;
  outlier: NamedSignal | null;
  consensus: number;
};

function twoOfThree(signals: NamedSignal[]): TwoOfThreeMatch | null {
  const present = signals.filter((row) => row.value != null && Number.isFinite(row.value));
  if (present.length < 2) return null;
  const pairs: Array<[NamedSignal, NamedSignal]> = [];
  for (let i = 0; i < present.length; i += 1) {
    for (let j = i + 1; j < present.length; j += 1) {
      if (withinThreshold(present[i]!.value, present[j]!.value)) pairs.push([present[i]!, present[j]!]);
    }
  }
  if (pairs.length === 0) return null;
  if (present.length === 2) {
    const [left, right] = pairs[0]!;
    return { left, right, outlier: null, consensus: averageOf(left.value, right.value)! };
  }
  const matching = pairs[0]!;
  const outlier = present.find((row) => row.id !== matching[0].id && row.id !== matching[1].id) ?? null;
  if (pairs.length >= 3) {
    return {
      left: present[0]!,
      right: present[1]!,
      outlier: null,
      consensus: (present[0]!.value! + present[1]!.value! + present[2]!.value!) / 3,
    };
  }
  if (outlier && withinThreshold(outlier.value, matching[0].value) && withinThreshold(outlier.value, matching[1].value)) {
    return {
      left: matching[0],
      right: matching[1],
      outlier: null,
      consensus: (matching[0].value! + matching[1].value! + outlier.value!) / 3,
    };
  }
  return {
    left: matching[0],
    right: matching[1],
    outlier,
    consensus: averageOf(matching[0].value, matching[1].value)!,
  };
}

function nciExplainsGap(capital: CapitalStructureCheck, nci: number | null): boolean {
  if (nci == null || !Number.isFinite(nci) || nci === 0) return false;
  if (capital.gap == null || !Number.isFinite(capital.gap) || capital.gap === 0) return false;
  return Math.abs(nci) / Math.abs(capital.gap) >= 0.5;
}

function upCReconciles(yahoo: ValuationSourceSnapshot, sec: ValuationSourceSnapshot): boolean {
  const nci = sec.noncontrollingInterest;
  if (nci == null || !Number.isFinite(nci) || nci === 0) return false;
  if (yahoo.marketCap == null || yahoo.enterpriseValue == null || sec.netDebt == null) return false;
  return withinThreshold(yahoo.marketCap + nci + sec.netDebt, yahoo.enterpriseValue);
}

function isUpCCase(
  yahoo: ValuationSourceSnapshot,
  sec: ValuationSourceSnapshot,
  capital: CapitalStructureCheck,
): boolean {
  const nci = sec.noncontrollingInterest;
  if (nci == null || !Number.isFinite(nci) || nci === 0) return false;
  if (!capital.flagged) return false;
  return nciExplainsGap(capital, nci) || upCReconciles(yahoo, sec);
}

function usd(value: number | null): string {
  return formatMaybeUsdCompact(value);
}

function buildLiveEnterpriseValue(
  yahoo: ValuationSourceSnapshot,
  fmp: ValuationSourceSnapshot,
  sec: ValuationSourceSnapshot,
): LiveEnterpriseValueCheck {
  const picked = pickLiveNetDebt(sec, fmp);
  const nci = sec.noncontrollingInterest;
  const fmpSecLiveEv = liveEnterpriseValue(fmp.marketCap, picked.value, nci);
  const yahooSecLiveEv = liveEnterpriseValue(yahoo.marketCap, picked.value, nci);
  const pair = pairCheck(
    "yahoo",
    "fmp",
    yahoo.enterpriseValue,
    fmpSecLiveEv,
    ENTERPRISE_VALUE_DIVERGENCE_THRESHOLD,
  );
  return {
    yahooEv: yahoo.enterpriseValue,
    fmpSecLiveEv,
    yahooSecLiveEv,
    fmpAnnualEv: fmp.enterpriseValue,
    netDebtUsed: picked.value,
    netDebtSource: picked.source,
    noncontrollingInterest: nci,
    pair,
  };
}

function caseARecommendation(
  yahoo: ValuationSourceSnapshot,
  fmp: ValuationSourceSnapshot,
  liveEv: LiveEnterpriseValueCheck,
  verified: boolean,
): ValuationRecommendation {
  const mcMatch = withinThreshold(yahoo.marketCap, fmp.marketCap);
  const recommendedMarketCap = mcMatch ? averageOf(yahoo.marketCap, fmp.marketCap) : (yahoo.marketCap ?? fmp.marketCap);
  const liveEvMatch = liveEv.pair.comparable && !liveEv.pair.flagged;
  const recommendedEnterpriseValue = liveEvMatch
    ? (yahoo.enterpriseValue ?? liveEv.fmpSecLiveEv)
    : (yahoo.enterpriseValue ?? liveEv.yahooSecLiveEv ?? liveEv.fmpSecLiveEv);
  const marketCapBasis = mcMatch
    ? "2-source consensus (Yahoo + FMP)"
    : yahoo.marketCap != null
      ? "Yahoo Market Cap"
      : "FMP Market Cap";
  const enterpriseValueBasis = liveEvMatch
    ? "2-source live EV (Yahoo + FMP/SEC)"
    : yahoo.enterpriseValue != null
      ? "Yahoo Enterprise Value"
      : "Live FMP Market Cap + SEC net debt";
  return {
    recommendedMarketCap,
    recommendedEnterpriseValue,
    marketCapBasis,
    enterpriseValueBasis,
    confidence: verified ? "high" : "medium",
    solutionHeadline: verified
      ? "2-source consensus — Market Cap and live Enterprise Value agree"
      : "Use available Market Cap and Enterprise Value; a second live source is incomplete",
    guidance: verified
      ? "Yahoo and FMP Market Cap agree within 10%, and Yahoo EV matches live FMP Market Cap + SEC net debt. Market Cap and EV multiples are comparable."
      : "Treat these figures as provisional until a second live source confirms Market Cap and Enterprise Value.",
    matchingSources: verified ? ["Yahoo", "FMP"] : [],
    outlierSource: null,
  };
}

function caseBRecommendation(
  yahoo: ValuationSourceSnapshot,
  fmp: ValuationSourceSnapshot,
  sec: ValuationSourceSnapshot,
): ValuationRecommendation {
  const nci = sec.noncontrollingInterest ?? 0;
  const reconciledEquity = yahoo.marketCap != null ? yahoo.marketCap + nci : null;
  const reconstructedEv =
    yahoo.marketCap != null && sec.netDebt != null ? yahoo.marketCap + nci + sec.netDebt : null;
  const recommendedEnterpriseValue = yahoo.enterpriseValue;
  const price = yahooPrice(yahoo);
  const secSharesTimesPrice =
    price != null && sec.sharesOutstanding != null ? price * sec.sharesOutstanding : null;
  const impliedEquityFromEv =
    yahoo.enterpriseValue != null && sec.netDebt != null ? yahoo.enterpriseValue - sec.netDebt : null;
  const notes: string[] = [];
  if (secSharesTimesPrice != null && impliedEquityFromEv != null && withinThreshold(secSharesTimesPrice, impliedEquityFromEv)) {
    notes.push(`SEC shares × price (${usd(secSharesTimesPrice)}) also matches EV − SEC net debt.`);
  }
  if (fmp.marketCap != null && reconciledEquity != null && withinThreshold(fmp.marketCap, reconciledEquity)) {
    notes.push(`FMP Market Cap (${usd(fmp.marketCap)}) matches reconciled total equity.`);
  }
  const extra = notes.length > 0 ? ` ${notes.join(" ")}` : "";
  return {
    recommendedMarketCap: reconciledEquity,
    recommendedEnterpriseValue,
    marketCapBasis: "Reconciled Total Equity (Yahoo Class A + SEC Noncontrolling Interest)",
    enterpriseValueBasis:
      reconstructedEv != null
        ? `Yahoo EV; matches Yahoo Class A + SEC NCI + SEC net debt (${usd(reconstructedEv)})`
        : "Yahoo Enterprise Value",
    confidence: "reconciled",
    solutionHeadline: `Use Enterprise Value (${usd(recommendedEnterpriseValue)}) — Market Cap is Class-A only`,
    guidance: `Use EV (${usd(recommendedEnterpriseValue)}) and EV multiples (EV/Sales, EV/EBITDA), or reconciled total equity (~${usd(reconciledEquity)}). Do not use Class-A-only Market Cap (${usd(yahoo.marketCap)}) or trailing P/E.${extra}`,
    matchingSources: ["Yahoo EV", "Yahoo Class A + SEC NCI + SEC net debt"],
    outlierSource: "Yahoo Class-A Market Cap",
  };
}

function caseCRecommendation(
  yahoo: ValuationSourceSnapshot,
  fmp: ValuationSourceSnapshot,
  sec: ValuationSourceSnapshot,
  liveEv: LiveEnterpriseValueCheck,
): ValuationRecommendation {
  const impliedMcFromEv =
    yahoo.enterpriseValue != null && sec.netDebt != null
      ? yahoo.enterpriseValue - sec.netDebt - (sec.noncontrollingInterest ?? 0)
      : null;
  const mcMatch = twoOfThree([
    { id: "yahoo", label: "Yahoo", value: yahoo.marketCap },
    { id: "fmp", label: "FMP", value: fmp.marketCap },
    { id: "sec", label: "SEC Shares × Price", value: secImpliedMarketCap(yahoo, sec) },
  ]);
  const evMatch = twoOfThree([
    { id: "yahoo", label: "Yahoo EV", value: yahoo.enterpriseValue },
    { id: "fmp", label: "FMP/SEC live EV", value: liveEv.fmpSecLiveEv },
    { id: "yahoo-sec", label: "Yahoo Market Cap + SEC net debt", value: liveEv.yahooSecLiveEv },
  ]);
  const mcFromEvBridge =
    impliedMcFromEv != null && yahoo.marketCap != null && withinThreshold(impliedMcFromEv, yahoo.marketCap)
      ? yahoo.marketCap
      : impliedMcFromEv != null && fmp.marketCap != null && withinThreshold(impliedMcFromEv, fmp.marketCap)
        ? fmp.marketCap
        : null;

  if (mcMatch || evMatch || mcFromEvBridge != null) {
    const recommendedMarketCap = mcMatch?.consensus ?? mcFromEvBridge ?? yahoo.marketCap ?? fmp.marketCap;
    const recommendedEnterpriseValue = evMatch?.consensus ?? yahoo.enterpriseValue ?? liveEv.fmpSecLiveEv;
    const outlier = mcMatch?.outlier?.label ?? evMatch?.outlier?.label ?? null;
    const matchingSources = [
      ...(mcMatch ? [mcMatch.left.label, mcMatch.right.label] : []),
      ...(evMatch ? [evMatch.left.label, evMatch.right.label] : []),
    ];
    const uniqueMatching = [...new Set(matchingSources)];
    const pairLabel = mcMatch
      ? `${mcMatch.left.label} + ${mcMatch.right.label}`
      : evMatch
        ? `${evMatch.left.label} + ${evMatch.right.label}`
        : "EV − SEC net debt";
    return {
      recommendedMarketCap,
      recommendedEnterpriseValue,
      marketCapBasis: mcMatch
        ? `2-source consensus (${mcMatch.left.label} + ${mcMatch.right.label})`
        : mcFromEvBridge != null
          ? "Market Cap confirmed by EV − SEC net debt"
          : "Available Market Cap",
      enterpriseValueBasis: evMatch
        ? `2-source live EV (${evMatch.left.label} + ${evMatch.right.label})`
        : "Available Enterprise Value",
      confidence: outlier ? "medium" : "high",
      solutionHeadline: outlier
        ? `Use the 2-source match (${pairLabel}) — ${outlier} is the outlier`
        : `Use the matching Market Cap and Enterprise Value from ${pairLabel}`,
      guidance: outlier
        ? `${pairLabel} agree within 10%. ${outlier} is the outlier. Prefer the matching pair for multiples and ignore the outlier until the latest filing is confirmed.`
        : `Two live sources agree within 10%. Prefer ${usd(recommendedMarketCap)} Market Cap and ${usd(recommendedEnterpriseValue)} Enterprise Value.`,
      matchingSources: uniqueMatching,
      outlierSource: outlier,
    };
  }

  return {
    recommendedMarketCap: null,
    recommendedEnterpriseValue: yahoo.enterpriseValue,
    marketCapBasis: "Unconfirmed — no 2 sources match",
    enterpriseValueBasis: yahoo.enterpriseValue != null ? "Yahoo Enterprise Value (unconfirmed)" : "Unavailable",
    confidence: "low",
    solutionHeadline: "No 2 sources match — verify latest 10-Q/10-K share count before relying on Market Cap multiples",
    guidance:
      "Open the Filings tab and confirm the latest 10-Q/10-K share count before using Market Cap, P/E, or P/S. Enterprise Value is safer only after the share-count basis is confirmed.",
    matchingSources: [],
    outlierSource: null,
  };
}

function buildRecommendation(input: {
  yahoo: ValuationSourceSnapshot;
  fmp: ValuationSourceSnapshot;
  sec: ValuationSourceSnapshot;
  capital: CapitalStructureCheck;
  liveEv: LiveEnterpriseValueCheck;
  hasWarning: boolean;
  verified: boolean;
}): ValuationRecommendation {
  if (isUpCCase(input.yahoo, input.sec, input.capital)) {
    return caseBRecommendation(input.yahoo, input.fmp, input.sec);
  }
  if (!input.hasWarning) {
    return caseARecommendation(input.yahoo, input.fmp, input.liveEv, input.verified);
  }
  return caseCRecommendation(input.yahoo, input.fmp, input.sec, input.liveEv);
}

export function emptyValuationCheck(detail?: string): ValuationCheckPayload {
  const yahoo = emptySource("yahoo", "unavailable", detail ?? "Yahoo Finance unavailable");
  const fmp = emptySource("fmp", "unavailable", "FMP unavailable");
  const sec = emptySource("sec", "unavailable", "SEC EDGAR unavailable");
  return computeValuationCheck({ yahoo, fmp, sec, fetchedAt: null, cache: false, stale: false });
}

/** Build the structured cross-check from already-fetched source snapshots. Never invents missing figures. */
export function computeValuationCheck(input: {
  yahoo: ValuationSourceSnapshot;
  fmp: ValuationSourceSnapshot;
  sec: ValuationSourceSnapshot;
  fetchedAt?: string | null;
  cache?: boolean;
  stale?: boolean;
}): ValuationCheckPayload {
  const sourcesChecked = [input.yahoo, input.fmp, input.sec];
  const marketCap = pairCheck("yahoo", "fmp", input.yahoo.marketCap, input.fmp.marketCap, MARKET_CAP_DIVERGENCE_THRESHOLD);
  const liveEnterpriseValueCheck = buildLiveEnterpriseValue(input.yahoo, input.fmp, input.sec);
  const enterpriseValue = liveEnterpriseValueCheck.pair;
  const sharesOutstanding = pairCheck(
    "yahoo",
    "fmp",
    input.yahoo.sharesOutstanding,
    input.fmp.sharesOutstanding,
    SHARE_COUNT_DIVERGENCE_THRESHOLD,
  );
  const capitalStructure = capitalStructureCheck(input.yahoo, sourcesChecked);
  const flags: ValuationFlagId[] = [];
  if (marketCap.flagged) flags.push("market_cap_source_divergence");
  if (enterpriseValue.flagged) flags.push("enterprise_value_source_divergence");
  if (sharesOutstanding.flagged) flags.push("share_count_source_divergence");
  if (capitalStructure.flagged) flags.push("capital_structure_mismatch");

  const sourcesMatched: string[] = [];
  const sourcesDiverged: string[] = [];
  if (marketCap.comparable) {
    (marketCap.flagged ? sourcesDiverged : sourcesMatched).push("Yahoo vs FMP Market Cap");
  }
  if (enterpriseValue.comparable) {
    (enterpriseValue.flagged ? sourcesDiverged : sourcesMatched).push("Yahoo EV vs live FMP/SEC EV");
  }
  if (sharesOutstanding.comparable) {
    (sharesOutstanding.flagged ? sourcesDiverged : sourcesMatched).push("Yahoo vs FMP shares outstanding");
  }
  if (capitalStructure.comparable) {
    (capitalStructure.flagged ? sourcesDiverged : sourcesMatched).push("EV − Market Cap vs net debt");
  }

  const twoMarketSources = input.yahoo.status === "ok" && input.fmp.status === "ok";
  const verified =
    flags.length === 0 &&
    twoMarketSources &&
    marketCap.comparable &&
    !marketCap.flagged &&
    (!enterpriseValue.comparable || !enterpriseValue.flagged);

  const hasWarning = flags.length > 0;
  const recommendation = buildRecommendation({
    yahoo: input.yahoo,
    fmp: input.fmp,
    sec: input.sec,
    capital: capitalStructure,
    liveEv: liveEnterpriseValueCheck,
    hasWarning,
    verified,
  });

  return {
    hasWarning,
    verified,
    headline: hasWarning ? VALUATION_MISMATCH_HEADLINE : null,
    explanation: explanationFor(flags, capitalStructure),
    flags,
    sourcesChecked,
    sourcesMatched,
    sourcesDiverged,
    marketCap,
    enterpriseValue,
    sharesOutstanding,
    capitalStructure,
    liveEnterpriseValue: liveEnterpriseValueCheck,
    recommendation,
    fetchedAt: input.fetchedAt ?? null,
    cache: Boolean(input.cache),
    stale: Boolean(input.stale),
  };
}
