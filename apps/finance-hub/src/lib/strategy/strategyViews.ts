import type { StrategyTabSlug } from "@/lib/strategy/strategyCategories";

export const STRATEGY_VIEWS = ["active", "history", "ledger", "uncategorized"] as const;
export type StrategyViewSlug = (typeof STRATEGY_VIEWS)[number];

export const STRATEGY_VIEW_META: { slug: StrategyViewSlug; label: string }[] = [
  { slug: "active", label: "Active Book" },
  { slug: "history", label: "History & Realized" },
  { slug: "ledger", label: "Ledger" },
  { slug: "uncategorized", label: "Uncategorized" },
];

const LEGACY_TO_VIEW: Record<string, StrategyViewSlug> = {
  situations: "active",
  realized: "history",
  all: "ledger",
  "covered-calls": "ledger",
  "naked-calls": "ledger",
  earnings: "ledger",
  "options-sales": "ledger",
  "short-strangles": "ledger",
  butterflies: "ledger",
  leaps: "ledger",
  "long-calls": "ledger",
  "long-puts": "ledger",
  spreads: "ledger",
  uncategorized: "uncategorized",
};

export function isStrategyViewSlug(value: string): value is StrategyViewSlug {
  return (STRATEGY_VIEWS as readonly string[]).includes(value);
}

export function resolveStrategyView(category: string): StrategyViewSlug | null {
  if (isStrategyViewSlug(category)) return category;
  return LEGACY_TO_VIEW[category] ?? null;
}

export function legacyStrategyRedirect(category: string): string | null {
  if (isStrategyViewSlug(category)) return null;
  const view = LEGACY_TO_VIEW[category];
  if (!view) return null;
  if (view === "ledger" && category !== "all") {
    return `/strategies/ledger?type=${encodeURIComponent(category)}`;
  }
  return `/strategies/${view}`;
}

export function strategyLabHref(symbol: string): string {
  const sym = symbol.trim().toUpperCase();
  return `/strategy-lab?symbol=${encodeURIComponent(sym)}`;
}

export function parseStrategyLabSymbol(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (value ?? "").trim().toUpperCase();
}

export function ledgerCategoryFromType(raw: string | null | undefined): StrategyTabSlug {
  const value = (raw ?? "").trim();
  if (!value || value === "all") return "all";
  return value as StrategyTabSlug;
}
