import { Suspense } from "react";

import { ComparePageClient } from "@/app/compare/ComparePageClient";

export default function ComparePage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-zinc-300">Loading compare…</div>}>
      <ComparePageClient />
    </Suspense>
  );
}
