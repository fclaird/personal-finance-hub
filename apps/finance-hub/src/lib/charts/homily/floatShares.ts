function asPositive(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

function walk(raw: unknown, keys: readonly string[]): number | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  for (const key of keys) {
    const hit = asPositive(row[key]);
    if (hit != null) return hit;
  }
  for (const value of Object.values(row)) {
    if (value && typeof value === "object") {
      const nested = walk(value, keys);
      if (nested != null) return nested;
    }
  }
  return null;
}

const FLOAT_KEYS = ["floatShares", "sharesFloat", "float", "freeFloat", "shareFloat"] as const;
const SHARES_KEYS = ["sharesOutstanding", "shares_outstanding", "outstandingShares"] as const;

/**
 * Prefer free float. Shares outstanding is the fallback already stored on
 * Schwab fundamentals snapshots. Missing both means the CYQ engine uses the
 * volume-ratio turnover proxy.
 */
export function floatSharesFromFundamentals(raw: unknown): { shares: number | null; source: "float" | "outstanding" | null } {
  const floated = walk(raw, FLOAT_KEYS);
  if (floated != null) return { shares: floated, source: "float" };
  const outstanding = walk(raw, SHARES_KEYS);
  if (outstanding != null) return { shares: outstanding, source: "outstanding" };
  return { shares: null, source: null };
}
