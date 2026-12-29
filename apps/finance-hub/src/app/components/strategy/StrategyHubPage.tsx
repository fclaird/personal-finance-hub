"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { EditablePageHeading } from "@/app/components/EditableHeading";
import { LiveStructureBooks } from "@/app/components/strategy/LiveStructureBooks";
import { RealizedPnlPanel } from "@/app/components/strategy/RealizedPnlPanel";
import { SituationsPanel } from "@/app/components/strategy/SituationsPanel";
import { StrategyStatsPanel } from "@/app/components/strategy/StrategyStatsPanel";
import { StrategyTabBar } from "@/app/components/strategy/StrategyTabBar";
import { StrategyTradesTable } from "@/app/components/strategy/StrategyTradesTable";
import { usePrivacy } from "@/app/components/PrivacyProvider";
import type { OptionRiskSummary } from "@/lib/alerts/optionRisk";
import { formatUsd2 } from "@/lib/format";
import type { SituationView } from "@/lib/situations/apiTypes";
import { STRATEGY_TAB_META, type StrategyTabSlug } from "@/lib/strategy/strategyCategories";
import type { StrategyViewSlug } from "@/lib/strategy/strategyViews";
import { MAX_TRANSACTION_LOOKBACK_DAYS } from "@/lib/schwab/config";
import type { StrategyStats, StrategyTradeApiRow } from "@/lib/strategy/strategyTradeStats";

const LEDGER_FILTERS: Array<{ slug: StrategyTabSlug; label: string }> = [
  { slug: "all", label: "All fills" },
  ...STRATEGY_TAB_META.filter((tab) => !["all", "situations", "realized"].includes(tab.slug)).map((tab) => ({
    slug: tab.slug,
    label: tab.label,
  })),
];

export function StrategyHubPage({ view, ledgerType }: { view: StrategyViewSlug; ledgerType: string | null }) {
  const privacy = usePrivacy();
  const [situations, setSituations] = useState<SituationView[]>([]);
  const [situationsReady, setSituationsReady] = useState(false);
  const [ticker, setTicker] = useState("");
  const [ledgerCategory, setLedgerCategory] = useState<StrategyTabSlug>(
    ledgerType && STRATEGY_TAB_META.some((tab) => tab.slug === ledgerType) ? (ledgerType as StrategyTabSlug) : "all",
  );
  const [trades, setTrades] = useState<StrategyTradeApiRow[]>([]);
  const [stats, setStats] = useState<StrategyStats | null>(null);
  const [uncategorizedCount, setUncategorizedCount] = useState(0);
  const [risk, setRisk] = useState<OptionRiskSummary | null>(null);
  const [earningsSoon, setEarningsSoon] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncingTx, setSyncingTx] = useState(false);

  const loadLedger = useCallback(async (category: StrategyTabSlug) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/strategy-trades?category=${encodeURIComponent(category)}`, { cache: "no-store" });
      const json = (await resp.json()) as {
        ok: boolean;
        trades?: StrategyTradeApiRow[];
        stats?: StrategyStats;
        error?: string;
      };
      if (!json.ok) throw new Error(json.error ?? "Failed to load ledger");
      setTrades(json.trades ?? []);
      setStats(json.stats ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setTrades([]);
      setStats(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetch("/api/strategy-trades?category=uncategorized", { cache: "no-store" })
      .then((resp) => resp.json() as Promise<{ ok?: boolean; trades?: unknown[] }>)
      .then((json) => setUncategorizedCount(json.ok ? (json.trades?.length ?? 0) : 0))
      .catch(() => setUncategorizedCount(0));
  }, []);

  useEffect(() => {
    if (view === "ledger") void loadLedger(ledgerCategory);
    if (view === "uncategorized") void loadLedger("uncategorized");
  }, [view, ledgerCategory, loadLedger]);

  useEffect(() => {
    if (view !== "active") return;
    void fetch("/api/option-risk", { cache: "no-store" })
      .then((resp) => resp.json() as Promise<OptionRiskSummary & { ok?: boolean }>)
      .then((json) => {
        if (json.ok) {
          setRisk({
            positions: json.positions ?? [],
            undefinedRiskCount: json.undefinedRiskCount ?? 0,
            nakedShortCount: json.nakedShortCount ?? 0,
            marginPressure: json.marginPressure ?? [],
          });
        }
      })
      .catch(() => setRisk(null));
    const today = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    void fetch(`/api/earnings?from=${today}&to=${to}&scope=household`, { cache: "no-store" })
      .then((resp) => resp.json() as Promise<{ ok?: boolean; rows?: Array<{ symbol: string; shortOptionThroughEarnings?: boolean }> }>)
      .then((json) => {
        const hits = (json.rows ?? []).filter((row) => row.shortOptionThroughEarnings).map((row) => row.symbol);
        setEarningsSoon(hits);
      })
      .catch(() => setEarningsSoon([]));
  }, [view]);

  const openSituations = useMemo(
    () => situations.filter((row) => row.status === "open" && row.linkStatus !== "rejected"),
    [situations],
  );

  const collateral = useMemo(() => {
    if (!risk) return 0;
    return risk.positions.reduce((sum, pos) => sum + (pos.marginSecured ?? 0), 0);
  }, [risk]);

  async function syncTransactionsNow() {
    setSyncingTx(true);
    try {
      const resp = await fetch("/api/schwab/transactions/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lookbackDays: MAX_TRANSACTION_LOOKBACK_DAYS }),
      });
      const json = (await resp.json()) as { ok?: boolean; error?: string };
      if (!json.ok) throw new Error(json.error ?? "Transaction sync failed");
      if (view === "ledger") await loadLedger(ledgerCategory);
      if (view === "uncategorized") await loadLedger("uncategorized");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncingTx(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            <EditablePageHeading pageId="option-strategies" defaultTitle="Option Strategies" />
          </h1>
          <p className="mt-1 text-sm text-zinc-300">
            Active book, realized history, and a single fill ledger. Analytics only — no orders.
          </p>
        </div>
        <Link
          href="/connections"
          className="shrink-0 rounded-full border border-zinc-400 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-100"
        >
          Connections
        </Link>
      </div>

      <StrategyTabBar view={view} uncategorizedCount={uncategorizedCount} />

      {view === "active" ? (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            <div className="rounded-xl border border-zinc-400 bg-zinc-950 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Open situations</div>
              <div className="mt-1 text-lg font-semibold text-zinc-50">
                {situationsReady ? openSituations.length : "Loading…"}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-400 bg-zinc-950 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Collateral / margin secured</div>
              <div className="mt-1 text-lg font-semibold text-zinc-50">{formatUsd2(collateral, { mask: privacy.masked })}</div>
            </div>
            <div className="rounded-xl border border-zinc-400 bg-zinc-950 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Undefined risk / naked shorts</div>
              <div className="mt-1 text-lg font-semibold text-zinc-50">
                {risk ? `${risk.undefinedRiskCount} / ${risk.nakedShortCount}` : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-400 bg-zinc-950 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Short through earnings</div>
              <div className="mt-1 text-sm font-semibold text-amber-200">
                {earningsSoon.length ? earningsSoon.join(", ") : "None in 14 days"}
              </div>
            </div>
          </div>
          <label className="flex max-w-xs flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-zinc-300">
            Ticker filter
            <input
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              placeholder="e.g. PLTR"
              className="h-9 rounded-md border border-zinc-400 bg-zinc-950 px-2 text-sm text-zinc-100 [color-scheme:dark]"
            />
          </label>
          <LiveStructureBooks
            kind="all"
            situations={situations}
            privacyMasked={privacy.masked}
            tickerFilter={ticker}
          />
          <SituationsPanel
            privacyMasked={privacy.masked}
            forcedStatus="open"
            onRows={setSituations}
            onLoaded={() => setSituationsReady(true)}
          />
        </>
      ) : null}

      {view === "history" ? (
        <>
          <RealizedPnlPanel privacyMasked={privacy.masked} />
          <SituationsPanel privacyMasked={privacy.masked} forcedStatus="closed" />
        </>
      ) : null}

      {view === "ledger" || view === "uncategorized" ? (
        <>
          {view === "ledger" ? (
            <div className="flex flex-wrap gap-2">
              {LEDGER_FILTERS.map((filter) => (
                <button
                  key={filter.slug}
                  type="button"
                  onClick={() => setLedgerCategory(filter.slug)}
                  className={
                    "rounded-full px-2.5 py-0.5 text-xs font-medium " +
                    (ledgerCategory === filter.slug
                      ? "bg-zinc-100 text-zinc-950"
                      : "border border-zinc-400 text-zinc-200")
                  }
                >
                  {filter.label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadLedger(view === "uncategorized" ? "uncategorized" : ledgerCategory)}
              className="rounded-full border border-zinc-400 px-3 py-1.5 text-xs font-semibold text-zinc-100"
            >
              {loading ? "Loading…" : "Refresh"}
            </button>
            <button
              type="button"
              onClick={() => void syncTransactionsNow()}
              disabled={syncingTx}
              className="rounded-full border border-zinc-400 px-3 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-50"
            >
              {syncingTx ? "Syncing…" : "Sync transaction history"}
            </button>
          </div>
          {error ? <div className="rounded-xl bg-red-950/40 p-3 text-sm text-red-200">{error}</div> : null}
          <StrategyStatsPanel stats={stats} privacyMasked={privacy.masked} />
          <StrategyTradesTable rows={trades} privacyMasked={privacy.masked} showStrategyColumn />
        </>
      ) : null}
    </div>
  );
}
