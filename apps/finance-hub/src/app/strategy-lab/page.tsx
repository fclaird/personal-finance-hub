import { Suspense } from "react";

import { StrategyLabPage } from "@/app/components/strategyLab/StrategyLabPage";
import { parseStrategyLabSymbol } from "@/lib/strategy/strategyViews";

type PageProps = {
  searchParams: Promise<{ symbol?: string | string[] }>;
};

async function StrategyLabBody({ searchParams }: PageProps) {
  const query = await searchParams;
  return <StrategyLabPage initialSymbol={parseStrategyLabSymbol(query.symbol)} />;
}

export default function Page(props: PageProps) {
  return (
    <Suspense fallback={<div className="py-8 text-sm text-zinc-400">Loading Strategy Lab…</div>}>
      <StrategyLabBody {...props} />
    </Suspense>
  );
}
