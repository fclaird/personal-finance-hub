export type BeatMiss = "beat" | "miss" | "inline";

export type EarningsPrint = {
  period: string | null;
  date: string | null;
  actual: number | null;
  estimate: number | null;
  surprisePct: number | null;
  result: BeatMiss | null;
};

function finite(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** Compare actual EPS to the estimate. Missing either side stays null. */
export function earningsBeatMiss(actual: number | null | undefined, estimate: number | null | undefined): BeatMiss | null {
  if (typeof actual !== "number" || !Number.isFinite(actual)) return null;
  if (typeof estimate !== "number" || !Number.isFinite(estimate)) return null;
  const delta = actual - estimate;
  if (Math.abs(delta) < 1e-9) return "inline";
  return delta > 0 ? "beat" : "miss";
}

export function parseFinnhubEarningsHistory(payload: unknown, limit = 4): EarningsPrint[] {
  if (!Array.isArray(payload)) return [];
  const rows: EarningsPrint[] = [];
  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const actual = finite(row.actual);
    const estimate = finite(row.estimate);
    const surprisePct = finite(row.surprisePercent);
    const year = finite(row.year);
    const quarter = finite(row.quarter);
    const period =
      year != null && quarter != null ? `Q${Math.trunc(quarter)} ${Math.trunc(year)}` : typeof row.period === "string" ? row.period : null;
    const date = typeof row.period === "string" && /^\d{4}-\d{2}-\d{2}/.test(row.period) ? row.period.slice(0, 10) : null;
    rows.push({
      period,
      date,
      actual,
      estimate,
      surprisePct,
      result: earningsBeatMiss(actual, estimate),
    });
  }
  rows.sort((a, b) => (b.date ?? b.period ?? "").localeCompare(a.date ?? a.period ?? ""));
  return rows.slice(0, limit);
}

export function parseLocalEarningsRaw(rawJson: string | null | undefined): {
  epsEstimate: number | null;
  revenueEstimate: number | null;
  epsActual: number | null;
  revenueActual: number | null;
} {
  if (!rawJson) return { epsEstimate: null, revenueEstimate: null, epsActual: null, revenueActual: null };
  try {
    const row = JSON.parse(rawJson) as Record<string, unknown>;
    return {
      epsEstimate: finite(row.epsEstimated) ?? finite(row.epsEstimate),
      revenueEstimate: finite(row.revenueEstimated) ?? finite(row.revenueEstimate),
      epsActual: finite(row.eps) ?? finite(row.epsActual),
      revenueActual: finite(row.revenue) ?? finite(row.revenueActual),
    };
  } catch {
    return { epsEstimate: null, revenueEstimate: null, epsActual: null, revenueActual: null };
  }
}
