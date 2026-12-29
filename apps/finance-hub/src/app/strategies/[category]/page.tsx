import { Suspense } from "react";
import { PAGE_FRAME } from "@/app/components/pageFrame";
import { notFound, redirect } from "next/navigation";

import { StrategyHubPage } from "@/app/components/strategy/StrategyHubPage";
import { isStrategyTabSlug } from "@/lib/strategy/strategyCategories";
import { isStrategyViewSlug, legacyStrategyRedirect } from "@/lib/strategy/strategyViews";

type PageProps = {
  params: Promise<{ category: string }>;
  searchParams: Promise<{ type?: string }>;
};

function StrategyCategorySkeleton() {
  return <div className="py-8 text-sm text-zinc-500 dark:text-zinc-400">Loading strategies…</div>;
}

async function StrategyCategoryBody({ params, searchParams }: PageProps) {
  const { category } = await params;
  const query = await searchParams;
  const legacy = legacyStrategyRedirect(category);
  if (legacy) redirect(legacy);
  if (!isStrategyViewSlug(category) && !isStrategyTabSlug(category)) notFound();
  if (!isStrategyViewSlug(category)) notFound();
  return <StrategyHubPage view={category} ledgerType={query.type ?? null} />;
}

export default function Page(props: PageProps) {
  return (
    <div className={PAGE_FRAME}>
      <Suspense fallback={<StrategyCategorySkeleton />}>
        <StrategyCategoryBody {...props} />
      </Suspense>
    </div>
  );
}
