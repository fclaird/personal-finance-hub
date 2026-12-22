export const LAST_COMPANY_SYMBOL_KEY = "fh.company.lastSymbol.v1";
export const DEFAULT_COMPANY_SYMBOL = "PLTR";
export const COMPANY_NAV_HREF = "/terminal/symbol";
export const COMPANY_NAV_PREFIX = "/terminal/symbol";

export const COMPANY_TABS = ["overview", "financials", "filings", "news", "book"] as const;
export type CompanyTab = (typeof COMPANY_TABS)[number];

const TICKER = /^[A-Z][A-Z0-9./-]{0,14}$/;

export function normCompanySymbol(raw: string | null | undefined): string | null {
  const symbol = (raw ?? "").trim().toUpperCase().replace(/\./g, "-");
  if (!symbol || !TICKER.test(symbol)) return null;
  return symbol;
}

export function isCompanyPath(pathname: string): boolean {
  return pathname === COMPANY_NAV_HREF || pathname.startsWith(`${COMPANY_NAV_PREFIX}/`);
}

export function parseCompanyTab(raw: string | null | undefined): CompanyTab {
  const value = (raw ?? "").trim().toLowerCase();
  return (COMPANY_TABS as readonly string[]).includes(value) ? (value as CompanyTab) : "overview";
}

export function companyPageHref(symbol: string, tab?: CompanyTab | null): string {
  const sym = normCompanySymbol(symbol) ?? DEFAULT_COMPANY_SYMBOL;
  const path = `/terminal/symbol/${encodeURIComponent(sym)}`;
  if (!tab || tab === "overview") return path;
  return `${path}?tab=${encodeURIComponent(tab)}`;
}

export function readLastCompanySymbol(storage: { getItem(key: string): string | null } | null | undefined): string | null {
  if (!storage) return null;
  try {
    return normCompanySymbol(storage.getItem(LAST_COMPANY_SYMBOL_KEY));
  } catch {
    return null;
  }
}

export function writeLastCompanySymbol(
  storage: { setItem(key: string, value: string): void } | null | undefined,
  symbol: string,
): void {
  const next = normCompanySymbol(symbol);
  if (!storage || !next) return;
  try {
    storage.setItem(LAST_COMPANY_SYMBOL_KEY, next);
  } catch {
    /* ignore quota / private mode */
  }
}

/**
 * Last viewed ticker wins. Then the top book holding. Then PLTR.
 * Never invents a ticker that failed normalization.
 */
export function resolveCompanySymbol(opts: {
  lastViewed?: string | null;
  topBookHolding?: string | null;
}): string {
  return (
    normCompanySymbol(opts.lastViewed) ??
    normCompanySymbol(opts.topBookHolding) ??
    DEFAULT_COMPANY_SYMBOL
  );
}

export function resolveCompanyNavHref(opts: {
  lastViewed?: string | null;
  topBookHolding?: string | null;
  tab?: CompanyTab | null;
}): string {
  return companyPageHref(resolveCompanySymbol(opts), opts.tab);
}

export type RailQuoteRow = {
  symbol: string;
  last: number | null;
  change: number | null;
  changePercent: number | null;
};

export function filterRailRows<T extends { symbol: string }>(rows: readonly T[], query: string): T[] {
  const q = query.trim().toUpperCase();
  if (!q) return [...rows];
  return rows.filter((row) => row.symbol.trim().toUpperCase().includes(q));
}

/** Jump target: exact ticker match first, otherwise the first filtered row. */
export function jumpSymbolFromQuery<T extends { symbol: string }>(rows: readonly T[], query: string): string | null {
  const q = normCompanySymbol(query) ?? query.trim().toUpperCase();
  if (!q) return null;
  const exact = rows.find((row) => row.symbol.trim().toUpperCase() === q);
  if (exact) return exact.symbol.trim().toUpperCase();
  const filtered = filterRailRows(rows, q);
  if (filtered[0]) return filtered[0].symbol.trim().toUpperCase();
  return normCompanySymbol(q);
}

export function topBookHoldingFromExposure(
  rows: readonly { underlyingSymbol?: string | null; spotMarketValue?: number | null; syntheticMarketValue?: number | null }[],
): string | null {
  let best: { symbol: string; size: number } | null = null;
  for (const row of rows) {
    const symbol = normCompanySymbol(row.underlyingSymbol);
    if (!symbol) continue;
    const spot = typeof row.spotMarketValue === "number" && Number.isFinite(row.spotMarketValue) ? row.spotMarketValue : 0;
    const synth =
      typeof row.syntheticMarketValue === "number" && Number.isFinite(row.syntheticMarketValue)
        ? row.syntheticMarketValue
        : 0;
    const size = Math.abs(spot + synth);
    if (!best || size > best.size || (size === best.size && symbol.localeCompare(best.symbol) < 0)) {
      best = { symbol, size };
    }
  }
  return best?.symbol ?? null;
}
