import type { ParsedXbrlFinancials } from "@/lib/companyOverview/secXbrlFinancials";

/** Last annual SEC FCF and revenue, or a four-quarter sum when annual tags are missing. */
export function trailingFcfFromXbrl(parsed: ParsedXbrlFinancials | null | undefined): {
  freeCashFlow: number | null;
  revenue: number | null;
  lastReportedEnd: string | null;
  lastReportedFy: number | null;
} {
  const annual = parsed?.annual ?? [];
  const last = annual.length > 0 ? annual[annual.length - 1]! : null;
  for (let i = annual.length - 1; i >= 0; i -= 1) {
    const period = annual[i]!;
    if (period.revenue != null && period.revenue > 0 && period.freeCashFlow != null) {
      return {
        freeCashFlow: period.freeCashFlow,
        revenue: period.revenue,
        lastReportedEnd: last?.periodEnd ?? period.periodEnd,
        lastReportedFy: last?.fy ?? period.fy,
      };
    }
  }
  const quarterly = parsed?.quarterly ?? [];
  if (quarterly.length >= 4) {
    const last4 = quarterly.slice(-4);
    const revenues = last4.map((row) => row.revenue);
    const fcfs = last4.map((row) => row.freeCashFlow);
    if (revenues.every((value) => value != null) && fcfs.every((value) => value != null)) {
      const revenue = revenues.reduce((sum, value) => sum + (value ?? 0), 0);
      const freeCashFlow = fcfs.reduce((sum, value) => sum + (value ?? 0), 0);
      if (revenue > 0) {
        return {
          freeCashFlow,
          revenue,
          lastReportedEnd: last?.periodEnd ?? last4[last4.length - 1]!.periodEnd,
          lastReportedFy: last?.fy ?? null,
        };
      }
    }
  }
  return {
    freeCashFlow: null,
    revenue: null,
    lastReportedEnd: last?.periodEnd ?? null,
    lastReportedFy: last?.fy ?? null,
  };
}
