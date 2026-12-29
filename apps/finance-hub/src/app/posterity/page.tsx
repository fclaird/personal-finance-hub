"use client";

import { PAGE_FRAME } from "@/app/components/pageFrame";
import Link from "next/link";
import { useEffect, useState } from "react";

import { EditablePageHeading } from "@/app/components/EditableHeading";
import { usePrivacy } from "@/app/components/PrivacyProvider";
import { formatUsd2 } from "@/lib/format";
import { formatDisplayDate } from "@/lib/formatDate";

type Sleeve = {
  id: string;
  label: string;
  accountId: string | null;
  flavorHref: string | null;
  totalValue: number;
  cash: number;
  asOf: string | null;
  allocation: Array<{ label: string; marketValue: number; weight: number }>;
};

export default function FamilyKidsPage() {
  const privacy = usePrivacy();
  const [sleeves, setSleeves] = useState<Sleeve[]>([]);
  const [identityWarning, setIdentityWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const resp = await fetch("/api/family", { cache: "no-store" });
        const json = (await resp.json()) as {
          ok: boolean;
          sleeves?: Sleeve[];
          identityWarning?: string | null;
          error?: string;
        };
        if (!json.ok) throw new Error(json.error ?? "Failed to load family view");
        setSleeves(json.sleeves ?? []);
        setIdentityWarning(json.identityWarning ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  return (
    <div className={PAGE_FRAME}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          <EditablePageHeading pageId="posterity" defaultTitle="Family / Kids" />
        </h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
          Rorie, Peyton, and the Vanguard 529. Account IDs stay mapped as schwab_94558855 = Rorie and schwab_50138076 =
          Peyton.
        </p>
      </div>
      {identityWarning ? (
        <div className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
          {identityWarning}
        </div>
      ) : null}
      {error ? <p className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
      <div className="grid gap-4 lg:grid-cols-3">
        {sleeves.map((sleeve) => (
          <section key={sleeve.id} className="rounded-xl border border-zinc-400 bg-white p-4 dark:border-zinc-400 dark:bg-zinc-950">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold">{sleeve.label}</h2>
              {sleeve.flavorHref ? (
                <Link href="/connections" className="text-sm underline">
                  Open flavor
                </Link>
              ) : null}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div>
                <dt className="text-zinc-500 dark:text-zinc-300">Total value</dt>
                <dd className="font-semibold tabular-nums">{formatUsd2(sleeve.totalValue, { mask: privacy.masked })}</dd>
              </div>
              <div>
                <dt className="text-zinc-500 dark:text-zinc-300">Cash</dt>
                <dd className="font-semibold tabular-nums">{formatUsd2(sleeve.cash, { mask: privacy.masked })}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-zinc-500 dark:text-zinc-300">As of</dt>
                <dd>{sleeve.asOf ? formatDisplayDate(sleeve.asOf, { fallback: sleeve.asOf }) : "No snapshot yet"}</dd>
              </div>
            </dl>
            <ul className="mt-3 space-y-1 text-sm">
              {sleeve.allocation.map((slice) => (
                <li key={slice.label} className="flex justify-between gap-3">
                  <span className="capitalize">{slice.label}</span>
                  <span className="tabular-nums">
                    {formatUsd2(slice.marketValue, { mask: privacy.masked })} · {(slice.weight * 100).toFixed(0)}%
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
