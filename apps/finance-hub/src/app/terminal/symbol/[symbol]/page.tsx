import { Suspense } from "react";

import { CompanyOverviewClient } from "@/app/components/company/CompanyOverviewClient";

export default function TerminalSymbolPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-zinc-300">Loading company overview…</div>}>
      <CompanyOverviewClient />
    </Suspense>
  );
}
