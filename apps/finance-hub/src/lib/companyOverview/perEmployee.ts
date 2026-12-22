function finitePositive(v: number | null | undefined): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || !(v > 0)) return null;
  return v;
}

/**
 * Per-employee figure. Both inputs must be present and strictly greater than 0.
 * Missing, zero, or negative inputs stay null — never invent a ratio.
 */
export function perEmployee(total: number | null | undefined, employees: number | null | undefined): number | null {
  const num = finitePositive(total);
  const den = finitePositive(employees);
  if (num == null || den == null) return null;
  return num / den;
}

export function revenuePerEmployee(
  revenueTtm: number | null | undefined,
  employees: number | null | undefined,
): number | null {
  return perEmployee(revenueTtm, employees);
}

export function netIncomePerEmployee(
  netIncomeTtm: number | null | undefined,
  employees: number | null | undefined,
): number | null {
  return perEmployee(netIncomeTtm, employees);
}

/** Headcount change versus a prior print. Both counts must be present and > 0. */
export function employeeChange(
  current: number | null | undefined,
  prior: number | null | undefined,
): { delta: number; pct: number } | null {
  const now = finitePositive(current);
  const then = finitePositive(prior);
  if (now == null || then == null) return null;
  const delta = now - then;
  return { delta, pct: (delta / then) * 100 };
}
