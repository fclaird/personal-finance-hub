const DASH = "—";

export function dashIfEmpty(value: string | null | undefined): string {
  const s = (value ?? "").trim();
  return s ? s : DASH;
}

export function formatMaybeNumber(
  value: number | null | undefined,
  digits: number,
  opts?: { suffix?: string; prefix?: string },
): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH;
  const body = value.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${opts?.prefix ?? ""}${body}${opts?.suffix ?? ""}`;
}

export function formatMaybePct(value: number | null | undefined, digits = 2, alreadyPercent = false): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH;
  const pct = alreadyPercent ? value : value * 100;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(digits)}%`;
}

export function formatMaybeUsdCompact(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH;
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(2)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

export function formatMaybeUsd(value: number | null | undefined, digits = 2): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH;
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(value).toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function formatMaybeInt(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH;
  return Math.round(value).toLocaleString();
}

export function formatRangeReturn(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return DASH;
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export { DASH as COMPANY_DASH };
