/** Compare-page ticker list: 1 to 4 unique uppercase symbols, persisted in `?symbols=`. */

import { normCompanySymbol } from "@/lib/companyOverview/symbolRail";

export const MAX_COMPARE_SYMBOLS = 4;
export const COMPARE_HREF = "/compare";
export const COMPARE_POPULAR = ["SPY", "QQQ", "AAPL", "NVDA", "MSFT", "PLTR", "AMZN", "GOOGL"] as const;

export function parseCompareSymbols(raw: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw ?? "").split(/[,\s]+/)) {
    const symbol = normCompanySymbol(part);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push(symbol);
    if (out.length >= MAX_COMPARE_SYMBOLS) break;
  }
  return out;
}

export function serializeCompareSymbols(symbols: readonly string[]): string {
  return parseCompareSymbols(symbols.join(",")).join(",");
}

export function comparePageHref(symbols: readonly string[] | string | null | undefined): string {
  const parsed = typeof symbols === "string" || symbols == null ? parseCompareSymbols(symbols) : parseCompareSymbols(symbols.join(","));
  if (parsed.length === 0) return COMPARE_HREF;
  return `${COMPARE_HREF}?symbols=${parsed.map((symbol) => encodeURIComponent(symbol)).join(",")}`;
}

export function addCompareSymbol(current: readonly string[], nextRaw: string | null | undefined): string[] {
  const next = normCompanySymbol(nextRaw);
  if (!next) return parseCompareSymbols(current.join(","));
  return parseCompareSymbols([...current, next].join(","));
}

export function removeCompareSymbol(current: readonly string[], removeRaw: string | null | undefined): string[] {
  const remove = normCompanySymbol(removeRaw);
  if (!remove) return parseCompareSymbols(current.join(","));
  return parseCompareSymbols(current.filter((symbol) => normCompanySymbol(symbol) !== remove).join(","));
}

export function replaceCompareSymbol(
  current: readonly string[],
  index: number,
  nextRaw: string | null | undefined,
): string[] {
  const next = normCompanySymbol(nextRaw);
  const parsed = parseCompareSymbols(current.join(","));
  if (!next || index < 0 || index >= parsed.length) return parsed;
  const copy = [...parsed];
  copy[index] = next;
  return parseCompareSymbols(copy.join(","));
}
