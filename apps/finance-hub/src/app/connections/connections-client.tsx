"use client";

import { PAGE_FRAME } from "@/app/components/pageFrame";
import { useEffect, useMemo, useState } from "react";

import { DraggableTileLayout } from "@/app/components/DraggableTileLayout";
import { EditablePageHeading } from "@/app/components/EditableHeading";
import { FlavorPasswordDialog } from "@/app/components/FlavorPasswordDialog";
import { AddManualAccountDialog } from "@/app/components/ManualAccountDialogs";
import type { FlavorId } from "@/lib/flavor";
import { getFlavorConfig } from "@/lib/flavors/registry";
import { formatDisplayDateTime } from "@/lib/formatDate";
import { fetchSyncFresh, oncePerPageOpen } from "@/lib/pageOpenSync";
import { MAX_TRANSACTION_LOOKBACK_DAYS } from "@/lib/schwab/config";
import { SYNC_STAMP } from "@/lib/syncFreshness";

type FlavorOption = {
  id: FlavorId;
  label: string;
  features: { plaid: boolean };
  passwordRequired?: boolean;
  pillActiveClass?: string;
};

type SyncResult = { ok: boolean; accounts?: number; error?: string; skipped?: boolean };
type TxSyncResult = {
  ok: boolean;
  lookbackDays?: number;
  accountsUpdated?: number;
  transactionsUpserted?: number;
  classified?: number;
  error?: string;
};
type GreeksResult = { ok: boolean; updated?: number; error?: string; skipped?: boolean };
type SchwabStatus =
  | { ok: true; connected: false }
  | {
      ok: true;
      connected: true;
      obtainedAt: number;
      expiresAt: number;
      expiresInSec: number;
      accessValid: boolean;
      scope: string | null;
      tokenType: string | null;
    }
  | { ok: false; error: string };

type PlaidHandler = { open: () => void };
type PlaidLink = {
  create: (args: { token: string; onSuccess: (public_token: string) => void }) => PlaidHandler;
};

declare global {
  interface Window {
    Plaid?: PlaidLink;
  }
}

function flavorPillClass(active: boolean, activeClass: string) {
  return (
    "rounded-full px-4 py-2 text-sm font-medium " +
    (active
      ? activeClass
      : "border border-zinc-300 bg-white text-zinc-900 shadow-sm hover:bg-zinc-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5")
  );
}

export default function ConnectionsPage({
  listenWarning,
  initialPendingFlavor,
  initialUnlockError,
}: {
  listenWarning: string | null;
  initialPendingFlavor: FlavorId | null;
  initialUnlockError: string | null;
}) {
  const [flavor, setFlavor] = useState<FlavorId | null>(null);
  const [flavorOptions, setFlavorOptions] = useState<FlavorOption[]>([]);
  const [pendingFlavor, setPendingFlavor] = useState<FlavorId | null>(initialPendingFlavor);
  const [passwordOpen, setPasswordOpen] = useState(initialPendingFlavor != null);
  const [unlockError, setUnlockError] = useState<string | null>(initialUnlockError);
  const [syncing, setSyncing] = useState(false);
  const [syncingTx, setSyncingTx] = useState(false);
  const [result, setResult] = useState<SyncResult | null>(null);
  const [txResult, setTxResult] = useState<TxSyncResult | null>(null);
  const [greeks, setGreeks] = useState<GreeksResult | null>(null);
  const [refreshingGreeks, setRefreshingGreeks] = useState(false);
  const [schwabStatus, setSchwabStatus] = useState<SchwabStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [health, setHealth] = useState<{
    freshness: Array<{ id: string; label: string; asOf: string | null; stale: boolean; detail: string }>;
    accounts: Array<{ accountId: string; nickname: string; institution: string; lastSync: string | null; owningFlavor: string; bucket: string }>;
  } | null>(null);
  const [xStatus, setXStatus] = useState<{ configured?: boolean; connected?: boolean; error?: string } | null>(null);
  const [plaidMessage, setPlaidMessage] = useState<string | null>(null);
  const [manualAccounts, setManualAccounts] = useState<Array<{ id: string; name: string; nickname: string | null }>>([]);
  const [addManualOpen, setAddManualOpen] = useState(false);

  const body = useMemo(() => {
    if (!result) return null;
    if (!result.ok) return `Error: ${result.error ?? "Unknown error"}`;
    return `Synced ${result.accounts ?? 0} account(s).`;
  }, [result]);

  const txBody = useMemo(() => {
    if (!txResult) return null;
    if (!txResult.ok) return `Transactions: ${txResult.error ?? "Unknown error"}`;
    const lb = txResult.lookbackDays != null ? ` · ${txResult.lookbackDays}d lookback` : "";
    return `Transactions: ${txResult.transactionsUpserted ?? 0} upserted, ${txResult.classified ?? 0} classified across ${txResult.accountsUpdated ?? 0} account(s)${lb}.`;
  }, [txResult]);

  async function loadSchwabStatus(): Promise<SchwabStatus> {
    setCheckingStatus(true);
    try {
      const resp = await fetch("/api/schwab/status", { cache: "no-store" });
      const json = (await resp.json()) as SchwabStatus;
      setSchwabStatus(json);
      return json;
    } catch (e) {
      const failed: SchwabStatus = { ok: false, error: e instanceof Error ? e.message : String(e) };
      setSchwabStatus(failed);
      return failed;
    } finally {
      setCheckingStatus(false);
    }
  }

  async function loadFlavor() {
    try {
      const resp = await fetch("/api/flavor", { cache: "no-store" });
      const json = (await resp.json()) as {
        ok: boolean;
        flavor?: FlavorId | null;
        flavors?: FlavorOption[];
      };
      if (json.ok) {
        setFlavor(json.flavor ?? null);
        setFlavorOptions(json.flavors ?? []);
      }
    } catch {
      // ignore
    }
  }

  function beginFlavorUnlock(next: FlavorId) {
    setPendingFlavor(next);
    setUnlockError(null);
    setPasswordOpen(true);
  }

  function closePasswordDialog() {
    setPasswordOpen(false);
    setPendingFlavor(null);
    setUnlockError(null);
  }

  const pendingFlavorLabel =
    pendingFlavor != null ? (flavorOptions.find((f) => f.id === pendingFlavor)?.label ?? pendingFlavor) : "";
  const pendingPasswordRequired =
    pendingFlavor != null ? flavorOptions.find((f) => f.id === pendingFlavor)?.passwordRequired : undefined;

  useEffect(() => {
    if (!initialUnlockError) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("flavorUnlock") !== "invalid") return;
    params.delete("flavorUnlock");
    params.delete("flavor");
    const next = params.toString();
    window.history.replaceState(null, "", next ? `/connections?${next}` : "/connections");
  }, [initialUnlockError]);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      void (async () => {
        void loadFlavor();
        void fetch("/api/connections/health", { cache: "no-store" })
          .then((resp) => resp.json())
          .then((json: { ok?: boolean; freshness?: NonNullable<typeof health>["freshness"]; accounts?: NonNullable<typeof health>["accounts"] }) => {
            if (json.ok) setHealth({ freshness: json.freshness ?? [], accounts: json.accounts ?? [] });
          })
          .catch(() => undefined);
        void fetch("/api/x/status", { cache: "no-store" })
          .then((resp) => resp.json())
          .then((json: { ok?: boolean; configured?: boolean; connected?: boolean; error?: string }) => setXStatus(json))
          .catch((e: unknown) => setXStatus({ error: e instanceof Error ? e.message : String(e) }));
        void fetch("/api/accounts", { cache: "no-store" })
          .then((resp) => resp.json())
          .then((json: { accounts?: Array<{ id: string; name: string; nickname: string | null }> }) => {
            setManualAccounts((json.accounts ?? []).filter((row) => row.id.startsWith("manual_")));
          })
          .catch(() => undefined);
        const status = await loadSchwabStatus();
        if (cancelled || !status.ok || !status.connected) return;
        await oncePerPageOpen("connections.schwab", async () => {
          if (!(await fetchSyncFresh(SYNC_STAMP.schwabHoldings))) await syncNow(false);
          if (cancelled) return;
          if (!(await fetchSyncFresh(SYNC_STAMP.schwabGreeks))) await refreshGreeks(false);
        });
      })();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, []);

  const showPlaid = flavor == null || flavorOptions.find((f) => f.id === flavor)?.features.plaid !== false;
  const tileOrder = showPlaid
    ? (["flavor", "schwab", "health", "inventory", "manual", "x", "plaid"] as const)
    : (["flavor", "schwab", "health", "inventory", "manual", "x"] as const);

  async function syncNow(force: boolean) {
    setSyncing(true);
    setResult(null);
    setGreeks(null);
    try {
      const resp = await fetch("/api/schwab/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const json = (await resp.json()) as SyncResult;
      if (!json.skipped) setResult(json);
      await loadSchwabStatus();
    } catch (e) {
      setResult({ ok: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setSyncing(false);
    }
  }

  async function syncTransactionsNow() {
    setSyncingTx(true);
    setTxResult(null);
    try {
      const resp = await fetch("/api/schwab/transactions/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lookbackDays: MAX_TRANSACTION_LOOKBACK_DAYS }),
      });
      const json = (await resp.json()) as TxSyncResult;
      setTxResult(json);
      await loadSchwabStatus();
    } catch (e) {
      setTxResult({ ok: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setSyncingTx(false);
    }
  }

  async function refreshGreeks(force: boolean) {
    setRefreshingGreeks(true);
    setGreeks(null);
    try {
      const resp = await fetch("/api/schwab/refresh-greeks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const json = (await resp.json()) as GreeksResult;
      if (!json.skipped) setGreeks(json);
      await loadSchwabStatus();
    } catch (e) {
      setGreeks({ ok: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setRefreshingGreeks(false);
    }
  }

  return (
    <div className={PAGE_FRAME}>
      <FlavorPasswordDialog
        flavor={pendingFlavor}
        label={pendingFlavorLabel}
        passwordRequired={pendingPasswordRequired}
        open={passwordOpen}
        initialError={unlockError}
        onClose={closePasswordDialog}
      />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          <EditablePageHeading pageId="connections" defaultTitle="Connections & Data Health" />
        </h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Choose a flavor, connect Schwab, and check holdings, transactions, greeks, FHFA, and manual-account freshness.
        </p>
      </div>

      <DraggableTileLayout
        storageKey="fh.connections.tiles.v2"
        defaultOrder={[...tileOrder]}
        tiles={{
          flavor: {
            title: "Flavor",
            children: (
              <>
                <div className="text-sm text-zinc-600 dark:text-zinc-400">
                  Select a flavor, then enter its password to open the terminal. You can switch flavors here anytime.
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {flavorOptions.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={flavorPillClass(
                        flavor === f.id,
                        f.pillActiveClass ?? getFlavorConfig(f.id).accent.pillActiveClass,
                      )}
                      onClick={() => beginFlavorUnlock(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                {flavor == null ? (
                  <div className="mt-4 rounded-xl border border-amber-300/70 bg-amber-50/80 px-3 py-2 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    Pick a flavor and enter the password to continue.
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl bg-zinc-50 px-3 py-2 text-sm text-zinc-800 dark:bg-black/40 dark:text-zinc-200">
                    Last unlocked:{" "}
                    <span className="font-semibold">{flavorOptions.find((f) => f.id === flavor)?.label ?? flavor}</span>
                    {" · "}
                    <button
                      type="button"
                      className="font-medium underline underline-offset-2"
                      onClick={() => beginFlavorUnlock(flavor)}
                    >
                      Re-enter to open terminal
                    </button>
                  </div>
                )}
              </>
            ),
          },
          schwab: {
            title: "Schwab",
            children: (
              <>
        {listenWarning ? (
          <div className="mb-3 rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
            {listenWarning}
          </div>
        ) : null}
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-sm text-zinc-600 dark:text-zinc-400">
              Connect via OAuth, then sync holdings/positions into the local SQLite database.
            </div>
          </div>
          <a
            href="/api/schwab/start"
            className="shrink-0 rounded-full bg-zinc-950 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
          >
            {schwabStatus && schwabStatus.ok && schwabStatus.connected ? "Reconnect Schwab" : "Connect Schwab"}
          </a>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-300 bg-white/60 px-3 py-2 text-xs dark:border-white/20 dark:bg-black/20">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-zinc-700 dark:text-zinc-300">Status</span>
            {checkingStatus ? (
              <span className="text-zinc-600 dark:text-zinc-400">Checking…</span>
            ) : schwabStatus?.ok === true && schwabStatus.connected ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200">
                Connected
              </span>
            ) : schwabStatus?.ok === true && schwabStatus.connected === false ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                Not connected
              </span>
            ) : schwabStatus?.ok === false ? (
              <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-900 dark:bg-red-950/40 dark:text-red-200">
                Error
              </span>
            ) : (
              <span className="text-zinc-600 dark:text-zinc-400">—</span>
            )}

            {schwabStatus?.ok === true && schwabStatus.connected ? (
              <span className="text-zinc-600 dark:text-zinc-400">
                Access token: {schwabStatus.accessValid ? "valid" : "expiring (will refresh on next API call)"} · Obtained{" "}
                {formatDisplayDateTime(new Date(schwabStatus.obtainedAt).toISOString())} · Expires{" "}
                {formatDisplayDateTime(new Date(schwabStatus.expiresAt).toISOString())}
              </span>
            ) : null}

            {schwabStatus?.ok === false ? (
              <span className="text-zinc-600 dark:text-zinc-400">{schwabStatus.error}</span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => void loadSchwabStatus()}
            className="rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-zinc-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5"
          >
            Refresh status
          </button>
        </div>

        <details className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
          <summary className="cursor-pointer select-none">Setup notes</summary>
          <p className="mt-1.5">
            Schwab connect needs SCHWAB_CLIENT_ID, SCHWAB_CLIENT_SECRET, and SCHWAB_REDIRECT_URI in .env.local.
          </p>
        </details>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void syncNow(true)}
            disabled={syncing}
            className="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-sm hover:bg-zinc-50 disabled:opacity-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5"
          >
            {syncing ? "Syncing…" : "Sync now"}
          </button>
          <button
            type="button"
            onClick={() => void syncTransactionsNow()}
            disabled={syncingTx}
            className="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-sm hover:bg-zinc-50 disabled:opacity-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5"
            title={`Pull TRADE history in 59-day API windows (up to ${MAX_TRANSACTION_LOOKBACK_DAYS} days per account — may take a few minutes). Schwab may not return data older than they retain.`}
          >
            {syncingTx ? "Syncing transactions…" : "Sync transactions"}
          </button>
          <button
            type="button"
            onClick={() => void refreshGreeks(true)}
            disabled={refreshingGreeks}
            className="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-sm hover:bg-zinc-50 disabled:opacity-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5"
          >
            {refreshingGreeks ? "Refreshing options…" : "Refresh option quotes & greeks"}
          </button>
          <a
            href="/api/health"
            className="text-sm text-zinc-600 underline-offset-4 hover:underline dark:text-zinc-400"
            target="_blank"
            rel="noreferrer"
          >
            View health
          </a>
        </div>

        {body ? (
          <div className="mt-4 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-800 dark:bg-black/40 dark:text-zinc-200">
            {body}
          </div>
        ) : null}

        {txBody ? (
          <div
            className={
              "mt-3 rounded-xl p-3 text-sm " +
              (txResult?.ok
                ? "bg-zinc-50 text-zinc-800 dark:bg-black/40 dark:text-zinc-200"
                : "bg-red-50 text-red-900 dark:bg-red-950/30 dark:text-red-200")
            }
          >
            {txBody}
          </div>
        ) : null}

        {greeks ? (
          <div className="mt-3 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-800 dark:bg-black/40 dark:text-zinc-200">
            {greeks.ok
              ? `Updated ${greeks.updated ?? 0} option quote(s) (marks + greeks).`
              : `Option refresh error: ${greeks.error ?? "Unknown error"}`}
          </div>
        ) : null}
              </>
            ),
          },
          health: {
            title: "Data freshness",
            children: (
              <ul className="space-y-2 text-sm">
                {(health?.freshness ?? []).map((row) => (
                  <li key={row.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {row.label}
                      {row.stale ? <span className="ml-2 text-amber-300">stale</span> : null}
                    </span>
                    <span className="text-zinc-500 dark:text-zinc-300">{row.asOf ?? row.detail}</span>
                  </li>
                ))}
              </ul>
            ),
          },
          inventory: {
            title: "Account inventory",
            children: (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="text-[11px] uppercase text-zinc-500 dark:text-zinc-300">
                    <tr>
                      <th className="py-1 pr-3">Account</th>
                      <th className="py-1 pr-3">Institution</th>
                      <th className="py-1 pr-3">Flavor</th>
                      <th className="py-1">Last sync</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(health?.accounts ?? []).map((row) => (
                      <tr key={row.accountId} className="border-t border-zinc-200 dark:border-white/15">
                        <td className="py-1.5 pr-3">{row.nickname}</td>
                        <td className="py-1.5 pr-3">{row.institution}</td>
                        <td className="py-1.5 pr-3">{row.owningFlavor}</td>
                        <td className="py-1.5">{row.lastSync ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ),
          },
          manual: {
            title: "Manual accounts",
            children: (
              <div className="space-y-2 text-sm">
                <p className="text-zinc-600 dark:text-zinc-300">
                  Manual accounts, including the Vanguard 529, are managed here. Positions still lists their holdings.
                </p>
                {manualAccounts.length === 0 ? <p>No manual accounts yet.</p> : null}
                <ul className="space-y-1">
                  {manualAccounts.map((row) => (
                    <li key={row.id}>
                      {row.nickname?.trim() || row.name} · {row.id}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="rounded-full border border-zinc-400 px-3 py-1.5 text-sm dark:border-zinc-400"
                  onClick={() => setAddManualOpen(true)}
                >
                  Add manual account
                </button>
                <AddManualAccountDialog
                  open={addManualOpen}
                  onClose={() => setAddManualOpen(false)}
                  onSaved={() => {
                    setAddManualOpen(false);
                    void fetch("/api/accounts", { cache: "no-store" })
                      .then((resp) => resp.json())
                      .then((json: { accounts?: Array<{ id: string; name: string; nickname: string | null }> }) => {
                        setManualAccounts((json.accounts ?? []).filter((row) => row.id.startsWith("manual_")));
                      })
                      .catch(() => undefined);
                  }}
                />
              </div>
            ),
          },
          x: {
            title: "X OAuth",
            children: (
              <div className="text-sm">
                {xStatus?.error ? (
                  <p className="text-red-700 dark:text-red-300">{xStatus.error}</p>
                ) : xStatus?.connected ? (
                  <p>X is connected.</p>
                ) : xStatus?.configured ? (
                  <p>
                    X is configured but not connected.{" "}
                    <a href="/api/x/oauth/start" className="underline">
                      Connect X
                    </a>
                  </p>
                ) : (
                  <p>X OAuth is not configured on this machine.</p>
                )}
              </div>
            ),
          },
          ...(showPlaid
            ? {
                plaid: {
                  title: "Plaid",
                  children: (
                    <>
                      <div className="text-sm text-zinc-600 dark:text-zinc-400">
                        Optional Plaid ingestion. Errors stay on this card.
                      </div>
                      {plaidMessage ? <p className="mt-2 text-sm">{plaidMessage}</p> : null}
                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          className="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-sm hover:bg-zinc-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5"
                          onClick={async () => {
                            setPlaidMessage(null);
                            try {
                              const ensurePlaid = () =>
                                new Promise<void>((resolve, reject) => {
                                  if (window.Plaid) return resolve();
                                  const s = document.createElement("script");
                                  s.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
                                  s.async = true;
                                  s.onload = () => resolve();
                                  s.onerror = () => reject(new Error("Failed to load Plaid Link script"));
                                  document.head.appendChild(s);
                                });

                              await ensurePlaid();
                              const ltResp = await fetch("/api/plaid/link-token", { method: "POST" });
                              const raw = await ltResp.text().catch(() => "");
                              let ltJson: { ok: boolean; link_token?: string; error?: string };
                              try {
                                ltJson = raw ? (JSON.parse(raw) as typeof ltJson) : { ok: false, error: "Empty response" };
                              } catch {
                                throw new Error(
                                  `Plaid link token failed (${ltResp.status}): ${raw?.slice(0, 280) || "non-JSON body"}`,
                                );
                              }
                              if (!ltJson.ok || !ltJson.link_token) {
                                throw new Error(ltJson.error ?? `Failed to create link token (${ltResp.status})`);
                              }

                              const handler = window.Plaid?.create({
                                token: ltJson.link_token,
                                onSuccess: async (public_token: string) => {
                                  const ex = await fetch("/api/plaid/exchange", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ public_token }),
                                  });
                                  const body = (await ex.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
                                  setPlaidMessage(body?.ok ? "Plaid connected." : body?.error ?? "Plaid exchange failed");
                                },
                              });
                              if (!handler) throw new Error("Plaid Link is not available");
                              handler.open();
                            } catch (e) {
                              setPlaidMessage(e instanceof Error ? e.message : String(e));
                            }
                          }}
                        >
                          Connect Plaid
                        </button>
                        <button
                          type="button"
                          className="rounded-full border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-sm hover:bg-zinc-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5"
                          onClick={async () => {
                            setPlaidMessage(null);
                            try {
                              const resp = await fetch("/api/plaid/sync", { method: "POST" });
                              const json = (await resp.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
                              setPlaidMessage(json?.ok ? "Plaid holdings synced." : json?.error ?? `Plaid sync failed (${resp.status})`);
                            } catch (e) {
                              setPlaidMessage(e instanceof Error ? e.message : String(e));
                            }
                          }}
                        >
                          Sync Plaid holdings
                        </button>
                      </div>
                    </>
                  ),
                },
              }
            : {}),
        }}
      />
    </div>
  );
}

