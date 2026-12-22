import type { FinancialPeriod } from "@/lib/companyOverview/secXbrlFinancials";

export type WaterfallKind = "total" | "delta";

export type WaterfallStep = {
  key: string;
  label: string;
  /** Signed amount for the step. Totals are absolute levels; deltas are signed changes. */
  value: number | null;
  kind: WaterfallKind;
  /** Invisible base for a floating bar. Null when the step cannot be drawn. */
  base: number | null;
  /** Visible bar length. Always >= 0 when drawable. */
  rise: number | null;
};

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function drawable(base: number, riseSigned: number): { base: number; rise: number } {
  if (riseSigned >= 0) return { base, rise: riseSigned };
  return { base: base + riseSigned, rise: -riseSigned };
}

/**
 * Revenue → Cost of Revenue → Gross Profit → Operating Expenses → Operating Income
 * → Non-operating / Taxes → Net Income.
 * Missing inputs leave that step null. Derived lines use only reported figures.
 */
export function buildProfitWaterfall(period: Pick<
  FinancialPeriod,
  "revenue" | "costOfRevenue" | "grossProfit" | "operatingIncome" | "netIncome"
>): WaterfallStep[] {
  const revenue = finite(period.revenue);
  const cost = finite(period.costOfRevenue);
  const gross =
    finite(period.grossProfit) ?? (revenue != null && cost != null ? revenue - cost : null);
  const operatingIncome = finite(period.operatingIncome);
  const netIncome = finite(period.netIncome);
  const opex = gross != null && operatingIncome != null ? gross - operatingIncome : null;
  const belowOp = operatingIncome != null && netIncome != null ? netIncome - operatingIncome : null;

  const steps: WaterfallStep[] = [];

  const pushTotal = (key: string, label: string, value: number | null) => {
    if (value == null) {
      steps.push({ key, label, value: null, kind: "total", base: null, rise: null });
      return;
    }
    const bar = drawable(0, value);
    steps.push({ key, label, value, kind: "total", base: bar.base, rise: bar.rise });
  };

  const pushDelta = (key: string, label: string, from: number | null, delta: number | null) => {
    if (from == null || delta == null) {
      steps.push({ key, label, value: delta, kind: "delta", base: null, rise: null });
      return;
    }
    const bar = drawable(from, delta);
    steps.push({ key, label, value: delta, kind: "delta", base: bar.base, rise: bar.rise });
  };

  pushTotal("revenue", "Revenue", revenue);
  pushDelta("costOfRevenue", "Cost of Revenue", revenue, cost != null ? -Math.abs(cost) : cost);
  pushTotal("grossProfit", "Gross Profit", gross);
  pushDelta("opex", "Operating Expenses", gross, opex != null ? -opex : null);
  pushTotal("operatingIncome", "Operating Income", operatingIncome);
  pushDelta("belowOp", "Non-Operating / Taxes", operatingIncome, belowOp);
  pushTotal("netIncome", "Net Income", netIncome);
  return steps;
}
