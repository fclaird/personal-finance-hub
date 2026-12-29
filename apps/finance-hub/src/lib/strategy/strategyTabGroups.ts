import type { StrategyTabSlug } from "@/lib/strategy/strategyCategories";
import { STRATEGY_VIEW_META, type StrategyViewSlug } from "@/lib/strategy/strategyViews";

/** Product face of the short-premium book. */
export const DEFAULT_STRATEGY_HREF = "/strategies/active";

export const STRATEGY_TAB_GROUPS: { label: string | null; slugs: StrategyTabSlug[] }[] = [
  { label: null, slugs: ["all"] },
];

export const STRATEGY_VIEW_TABS = STRATEGY_VIEW_META;

export const SECONDARY_STRATEGY_SLUGS: StrategyTabSlug[] = ["uncategorized"];

export function isSecondaryStrategySlug(slug: StrategyTabSlug): boolean {
  return SECONDARY_STRATEGY_SLUGS.includes(slug);
}

export function isStrategyViewTab(slug: string): slug is StrategyViewSlug {
  return STRATEGY_VIEW_META.some((tab) => tab.slug === slug);
}
