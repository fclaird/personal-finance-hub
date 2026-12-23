"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import {
  readLastCompanySymbol,
  resolveCompanyNavHref,
  topBookHoldingFromExposure,
} from "@/lib/companyOverview/symbolRail";

export default function CompanyIndexPage() {
  const router = useRouter();

  useEffect(() => {
    const lastViewed = readLastCompanySymbol(window.localStorage);
    if (lastViewed) {
      router.replace(resolveCompanyNavHref({ lastViewed }));
      return;
    }
    let cancel = false;
    void fetch("/api/exposure", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; exposure?: Array<{ underlyingSymbol: string; spotMarketValue: number; syntheticMarketValue: number }> }>)
      .then((body) => {
        if (cancel) return;
        const top = body.ok ? topBookHoldingFromExposure(body.exposure ?? []) : null;
        router.replace(resolveCompanyNavHref({ topBookHolding: top }));
      })
      .catch(() => {
        if (!cancel) router.replace(resolveCompanyNavHref({}));
      });
    return () => {
      cancel = true;
    };
  }, [router]);

  return (
    <div className="flex flex-1 items-center justify-center bg-[#0a0a0a] p-8 text-sm text-zinc-300">
      Opening company overview…
    </div>
  );
}
