"use client";

import { PAGE_FRAME } from "@/app/components/pageFrame";
import Link from "next/link";
import { useEffect, useState } from "react";

import { usePrivacy } from "@/app/components/PrivacyProvider";
import { formatUsd2 } from "@/lib/format";

type Snapshot = {
  asOf: string;
  brokerage: number;
  retirement: number;
  plan529: number;
  cash: number;
  realEstateEquity: number | null;
  realEstateEstimated: boolean;
  mortgage: number;
  householdNetWorth: number | null;
  accounts: Array<{
    accountId: string;
    nickname: string;
    institution: string;
    purpose: string;
    taxType: string;
    marketValue: number;
    asOf: string | null;
  }>;
  topExposures: Array<{ symbol: string; marketValue: number }>;
};

export default function ContinuitySnapshotPage() {
  const privacy = usePrivacy();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const resp = await fetch("/api/reports/continuity", { cache: "no-store" });
        const json = (await resp.json()) as { ok: boolean; snapshot?: Snapshot; error?: string };
        if (!json.ok || !json.snapshot) throw new Error(json.error ?? "Failed to load snapshot");
        setSnapshot(json.snapshot);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  const usd = (v: number | null | undefined) => formatUsd2(v, { mask: privacy.masked });

  return (
    <div className={`${PAGE_FRAME} print:bg-white print:text-black`}>
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Family Continuity Snapshot</h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
            Household net worth across brokerage, retirement, 529, cash, and real estate equity.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-medium text-white"
          >
            Print
          </button>
          <Link href="/reports" className="rounded-lg border border-zinc-400 px-3 py-1.5 text-sm dark:border-zinc-400">
            Back to reports
          </Link>
        </div>
      </div>

      {error ? <p className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
      {snapshot ? (
        <>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">As of {snapshot.asOf}</p>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-zinc-400 p-3 dark:border-zinc-400">
              <dt className="text-xs uppercase text-zinc-500 dark:text-zinc-300">Household net worth</dt>
              <dd className="text-xl font-semibold tabular-nums">
                {usd(snapshot.householdNetWorth)}
                {snapshot.realEstateEstimated ? <span className="ml-2 text-xs font-medium">est.</span> : null}
              </dd>
            </div>
            <div className="rounded-xl border border-zinc-400 p-3 dark:border-zinc-400">
              <dt className="text-xs uppercase text-zinc-500 dark:text-zinc-300">Brokerage</dt>
              <dd className="font-semibold tabular-nums">{usd(snapshot.brokerage)}</dd>
            </div>
            <div className="rounded-xl border border-zinc-400 p-3 dark:border-zinc-400">
              <dt className="text-xs uppercase text-zinc-500 dark:text-zinc-300">Retirement</dt>
              <dd className="font-semibold tabular-nums">{usd(snapshot.retirement)}</dd>
            </div>
            <div className="rounded-xl border border-zinc-400 p-3 dark:border-zinc-400">
              <dt className="text-xs uppercase text-zinc-500 dark:text-zinc-300">529 / kids</dt>
              <dd className="font-semibold tabular-nums">{usd(snapshot.plan529)}</dd>
            </div>
            <div className="rounded-xl border border-zinc-400 p-3 dark:border-zinc-400">
              <dt className="text-xs uppercase text-zinc-500 dark:text-zinc-300">Cash</dt>
              <dd className="font-semibold tabular-nums">{usd(snapshot.cash)}</dd>
            </div>
            <div className="rounded-xl border border-zinc-400 p-3 dark:border-zinc-400">
              <dt className="text-xs uppercase text-zinc-500 dark:text-zinc-300">Real estate equity</dt>
              <dd className="font-semibold tabular-nums">
                {usd(snapshot.realEstateEquity)}
                {snapshot.realEstateEstimated ? <span className="ml-2 text-xs">est.</span> : null}
              </dd>
            </div>
            <div className="rounded-xl border border-zinc-400 p-3 dark:border-zinc-400">
              <dt className="text-xs uppercase text-zinc-500 dark:text-zinc-300">Mortgage</dt>
              <dd className="font-semibold tabular-nums">{usd(snapshot.mortgage)}</dd>
            </div>
          </dl>

          <section>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-200">
              Accounts
            </h2>
            <div className="overflow-x-auto rounded-xl border border-zinc-400 dark:border-zinc-400">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-50 text-[11px] uppercase text-zinc-500 dark:bg-zinc-900 dark:text-zinc-300">
                  <tr>
                    <th className="px-3 py-2">Account</th>
                    <th className="px-3 py-2">Institution</th>
                    <th className="px-3 py-2">Purpose</th>
                    <th className="px-3 py-2">Tax type</th>
                    <th className="px-3 py-2 text-right">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.accounts.map((row) => (
                    <tr key={row.accountId} className="border-t border-zinc-200 dark:border-white/20">
                      <td className="px-3 py-2">{row.nickname}</td>
                      <td className="px-3 py-2">{row.institution}</td>
                      <td className="px-3 py-2">{row.purpose}</td>
                      <td className="px-3 py-2">{row.taxType}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{usd(row.marketValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-200">
              Top exposures
            </h2>
            <ul className="space-y-1 text-sm">
              {snapshot.topExposures.map((row) => (
                <li key={row.symbol} className="flex justify-between gap-4">
                  <span>{row.symbol}</span>
                  <span className="tabular-nums">{usd(row.marketValue)}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : (
        <p className="text-sm text-zinc-500">Loading snapshot…</p>
      )}
    </div>
  );
}
