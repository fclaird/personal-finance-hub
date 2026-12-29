"use client";

import { PAGE_FRAME } from "@/app/components/pageFrame";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DraggableTileLayout } from "@/app/components/DraggableTileLayout";
import { EditablePageHeading } from "@/app/components/EditableHeading";
import { usePrivacy } from "@/app/components/PrivacyProvider";
import { SymbolLink } from "@/app/components/SymbolLink";
import { formatUsd2, formatUsdCompact } from "@/lib/format";
import { formatDisplayDate } from "@/lib/formatDate";
import { oncePerPageOpen } from "@/lib/pageOpenSync";
import { SYNC_STAMP } from "@/lib/syncFreshness";

type Row = {
  id: string;
  symbol: string;
  earnings_date: string;
  time_of_day: string | null;
  source: string;
  avg_dollar_volume_20d: number | null;
  days_to_earnings: number;
  sharesHeld: number;
  marketValue: number;
  marketValuePct: number;
  openOptionContracts: number;
  netDelta: number;
  nearestExpiry: string | null;
  shortOptionThroughEarnings: boolean;
  inHousehold: boolean;
};

type EarningsGetJson = {
  ok: boolean;
  rows?: Row[];
  finnhubConfigured?: boolean;
  finnhubSyncFresh?: boolean;
  error?: string;
};

type FinnhubSyncJson = {
  ok: boolean;
  error?: string;
  skipped?: boolean;
  eventsUpserted?: number;
  calendarRows?: number;
  volumeFetches?: number;
};

type PageActivity = "boot" | "finnhub" | "ready";

const PCT1 = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function earningsRangeQuery(scope: "household" | "calendar"): string {
  const today = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 50 * 86400000).toISOString().slice(0, 10);
  return `from=${today}&to=${to}&scope=${scope}`;
}

async function fetchEarnings(scope: "household" | "calendar"): Promise<EarningsGetJson> {
  const resp = await fetch(`/api/earnings?${earningsRangeQuery(scope)}`);
  const json = (await resp.json()) as EarningsGetJson;
  if (!json.ok) throw new Error(json.error ?? "Failed to load earnings");
  return json;
}

async function postFinnhubSync(force: boolean): Promise<FinnhubSyncJson> {
  const resp = await fetch("/api/earnings/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ finnhub: true, daysAhead: 50, force }),
  });
  return (await resp.json()) as FinnhubSyncJson;
}

function postFinnhubSyncOnce(): Promise<FinnhubSyncJson> {
  return oncePerPageOpen(SYNC_STAMP.earningsFinnhub, () => postFinnhubSync(false));
}

export default function EarningsPage() {
  const privacy = usePrivacy();
  const [scope, setScope] = useState<"household" | "calendar">("household");
  const [rows, setRows] = useState<Row[]>([]);
  const [finnhubConfigured, setFinnhubConfigured] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [activity, setActivity] = useState<PageActivity>("boot");

  const applyEarnings = useCallback((json: EarningsGetJson) => {
    setRows(json.rows ?? []);
    setFinnhubConfigured(!!json.finnhubConfigured);
  }, []);

  const load = useCallback(async () => {
    setError(null);
    const json = await fetchEarnings(scope);
    applyEarnings(json);
  }, [applyEarnings, scope]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const json = await fetchEarnings(scope);
        if (cancelled) return;
        applyEarnings(json);
        if (!json.finnhubConfigured || json.finnhubSyncFresh) {
          setActivity("ready");
          return;
        }
        setActivity("finnhub");
        const sync = await postFinnhubSyncOnce();
        if (cancelled) return;
        if (!sync.ok) throw new Error(sync.error ?? "Sync failed");
        if (!sync.skipped) {
          setMsg(`Finnhub: ${sync.calendarRows ?? 0} calendar row(s), ${sync.eventsUpserted ?? 0} event(s).`);
        }
        const again = await fetchEarnings(scope);
        if (cancelled) return;
        applyEarnings(again);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setActivity("ready");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyEarnings, scope]);

  const sorted = useMemo(
    () => [...rows].sort((a, b) => a.earnings_date.localeCompare(b.earnings_date) || a.symbol.localeCompare(b.symbol)),
    [rows],
  );

  const busy = activity !== "ready";

  async function syncFinnhub() {
    setActivity("finnhub");
    setMsg(null);
    setError(null);
    try {
      const json = await postFinnhubSync(true);
      if (!json.ok) throw new Error(json.error ?? "Sync failed");
      setMsg(`Finnhub: ${json.calendarRows ?? 0} calendar row(s), ${json.eventsUpserted ?? 0} event(s).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setActivity("ready");
    }
  }

  return (
    <div className={PAGE_FRAME}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            <EditablePageHeading pageId="earnings" defaultTitle="Household Catalyst Radar" />
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-300">
            Upcoming earnings for household holdings (equities and option underlyings) plus app watchlists, sorted by earnings date.
          </p>
        </div>
        <Link
          href="/connections"
          className="shrink-0 rounded-full border border-zinc-400 bg-zinc-950 px-4 py-2 text-sm font-medium text-zinc-100"
        >
          Connections
        </Link>
      </div>

      <DraggableTileLayout
        storageKey="fh.earnings.tiles.v2"
        defaultOrder={["sync", "radar"]}
        tiles={{
          sync: {
            title: "Sync & refresh",
            children: (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={busy || !finnhubConfigured}
                    onClick={() => void syncFinnhub()}
                    className="rounded-full bg-zinc-100 px-5 py-2.5 text-sm font-semibold text-zinc-950 disabled:opacity-50"
                  >
                    Sync Finnhub calendar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void load()}
                    className="rounded-full border border-zinc-400 px-4 py-2 text-sm font-medium text-zinc-100"
                  >
                    Refresh
                  </button>
                  <label className="flex items-center gap-2 text-sm text-zinc-200">
                    <input
                      type="checkbox"
                      checked={scope === "calendar"}
                      onChange={(e) => setScope(e.target.checked ? "calendar" : "household")}
                    />
                    Broader Finnhub calendar
                  </label>
                </div>
                {msg ? <div className="mt-4 rounded-xl bg-white/5 p-3 text-sm text-zinc-200">{msg}</div> : null}
                {error ? <div className="mt-4 rounded-xl bg-red-950/40 p-3 text-sm text-red-200">{error}</div> : null}
              </>
            ),
          },
          radar: {
            title: scope === "calendar" ? "Finnhub calendar" : "Household holdings + watchlists",
            children: (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-zinc-400 text-left text-zinc-300">
                      <th className="py-2 pr-4 font-medium">Symbol</th>
                      <th className="py-2 pr-4 font-medium">Earnings</th>
                      <th className="py-2 pr-4 text-right font-medium">Days</th>
                      <th className="py-2 pr-4 font-medium">Time</th>
                      <th className="py-2 pr-4 text-right font-medium">Shares</th>
                      <th className="py-2 pr-4 text-right font-medium">Market value</th>
                      <th className="py-2 pr-4 text-right font-medium">% of equity</th>
                      <th className="py-2 pr-4 text-right font-medium">Option cts</th>
                      <th className="py-2 pr-4 text-right font-medium">Net Δ</th>
                      <th className="py-2 pr-4 font-medium">Nearest expiry</th>
                      <th className="py-2 pr-4 font-medium">Short through earnings</th>
                      <th className="py-2 pr-4 text-right font-medium">20d $ADV</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((r) => (
                      <tr key={r.id} className="border-b border-white/15">
                        <td className="py-2 pr-4 font-medium">
                          <SymbolLink symbol={r.symbol}>{r.symbol}</SymbolLink>
                        </td>
                        <td className="py-2 pr-4 tabular-nums">{formatDisplayDate(r.earnings_date)}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{r.days_to_earnings}</td>
                        <td className="py-2 pr-4 uppercase text-zinc-300">{(r.time_of_day ?? "—").toString()}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{(r.sharesHeld ?? 0).toLocaleString()}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{formatUsd2(r.marketValue ?? 0, { mask: privacy.masked })}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{PCT1.format((r.marketValuePct ?? 0) * 100)}%</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{r.openOptionContracts ?? 0}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">{(r.netDelta ?? 0).toFixed(1)}</td>
                        <td className="py-2 pr-4 tabular-nums">{r.nearestExpiry ? formatDisplayDate(r.nearestExpiry) : "—"}</td>
                        <td className="py-2 pr-4">
                          {r.shortOptionThroughEarnings ? (
                            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-100">
                              Short through earnings
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">{formatUsdCompact(r.avg_dollar_volume_20d, { mask: privacy.masked })}</td>
                      </tr>
                    ))}
                    {sorted.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="py-8 text-center text-zinc-300">
                          {activity === "finnhub" ? "Syncing Finnhub calendar…" : activity === "boot" ? "Loading earnings…" : "No earnings rows in range."}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            ),
          },
        }}
      />
    </div>
  );
}
