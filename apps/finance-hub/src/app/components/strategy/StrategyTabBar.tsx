"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { STRATEGY_VIEW_META, type StrategyViewSlug } from "@/lib/strategy/strategyViews";

export function StrategyTabBar({
  view,
  uncategorizedCount,
}: {
  view: StrategyViewSlug;
  uncategorizedCount: number;
}) {
  const [showUncategorized, setShowUncategorized] = useState(view === "uncategorized" || uncategorizedCount > 0);

  useEffect(() => {
    if (view === "uncategorized" || uncategorizedCount > 0) setShowUncategorized(true);
  }, [view, uncategorizedCount]);

  const tabs = STRATEGY_VIEW_META.filter((tab) => tab.slug !== "uncategorized" || showUncategorized);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {tabs.map((tab) => (
        <Link
          key={tab.slug}
          href={`/strategies/${tab.slug}`}
          className={
            "rounded-full px-2.5 py-0.5 text-xs font-medium " +
            (tab.slug === view
              ? "bg-zinc-950 text-white dark:bg-white dark:text-black"
              : "border border-zinc-400 text-zinc-200 hover:bg-white/5")
          }
        >
          {tab.label}
          {tab.slug === "uncategorized" && uncategorizedCount > 0 ? ` (${uncategorizedCount})` : ""}
        </Link>
      ))}
    </div>
  );
}
