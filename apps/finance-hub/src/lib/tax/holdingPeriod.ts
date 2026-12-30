/** Calendar-day holding period. Short-term is 365 days or fewer; long-term is more than 365. */
export type HoldingTerm = "short" | "long" | "unknown";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function daysBetweenYmd(startYmd: string, endYmd: string): number | null {
  if (!YMD.test(startYmd) || !YMD.test(endYmd)) return null;
  const start = Date.parse(`${startYmd}T12:00:00Z`);
  const end = Date.parse(`${endYmd}T12:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.round((end - start) / 86_400_000);
}

export function holdingTermForDates(acquiredYmd: string | null | undefined, soldYmd: string | null | undefined): HoldingTerm {
  if (!acquiredYmd || !soldYmd) return "unknown";
  const days = daysBetweenYmd(acquiredYmd, soldYmd);
  if (days == null || days < 0) return "unknown";
  return days <= 365 ? "short" : "long";
}

export function addCalendarDaysYmd(ymd: string, days: number): string | null {
  if (!YMD.test(ymd) || !Number.isFinite(days)) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  const utc = Date.UTC(y!, m! - 1, d! + days);
  return new Date(utc).toISOString().slice(0, 10);
}
