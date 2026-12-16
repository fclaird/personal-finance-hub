/**
 * Schwab quote clocks are epoch milliseconds. Seconds and ISO strings are accepted
 * so a stored bundle can carry either shape. Anything else is not a trade time.
 */
export function phoneQuoteTimeMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return epochToMs(value);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return epochToMs(Number(trimmed));
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function phoneQuoteTimeIso(value: unknown): string | null {
  const ms = phoneQuoteTimeMs(value);
  return ms == null ? null : new Date(ms).toISOString();
}

function epochToMs(value: number): number | null {
  if (value >= 1e12 && value < 1e14) return Math.round(value);
  if (value >= 1e9 && value < 1e12) return Math.round(value * 1000);
  return null;
}
