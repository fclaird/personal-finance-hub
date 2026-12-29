"use client";

import { useCallback, useEffect, useState } from "react";

import { usePrivacy } from "@/app/components/PrivacyProvider";
import { formatUsd2 } from "@/lib/format";

type Target = { assetClass: string; targetWeight: number };

type DriftRow = {
  assetClass: string;
  currentWeight: number;
  targetWeight: number;
  drift: number;
  suggestedDeltaMarketValue: number;
};

type GuardrailsJson = {
  ok: boolean;
  error?: string;
  settings?: {
    maxSingleNamePct: number;
    minCashFloorUsd: number;
    routeTaxablePct: number;
    routeIraPct: number;
    route529Pct: number;
  };
  cashUsd?: number;
  cashFloorBreached?: boolean;
  capBreached?: boolean;
  maxName?: { symbol: string; weight: number } | null;
};

const field =
  "h-9 w-24 rounded-md border border-zinc-400 bg-zinc-950 px-2 text-sm text-zinc-100 [color-scheme:dark]";

export function GuardrailsCashFlowPanel() {
  const privacy = usePrivacy();
  const [includeSynthetic, setIncludeSynthetic] = useState(true);
  const [targets, setTargets] = useState<Target[]>([]);
  const [targetDrafts, setTargetDrafts] = useState<Record<string, string>>({});
  const [drift, setDrift] = useState<DriftRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [maxSingleNamePct, setMaxSingleNamePct] = useState("25");
  const [minCashFloorUsd, setMinCashFloorUsd] = useState("0");
  const [routeTaxablePct, setRouteTaxablePct] = useState("50");
  const [routeIraPct, setRouteIraPct] = useState("30");
  const [route529Pct, setRoute529Pct] = useState("20");
  const [status, setStatus] = useState<GuardrailsJson | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const [tResp, rResp, gResp] = await Promise.all([
      fetch("/api/targets", { cache: "no-store" }),
      fetch(`/api/rebalancing?synthetic=${includeSynthetic ? "1" : "0"}`, { cache: "no-store" }),
      fetch("/api/allocation/guardrails", { cache: "no-store" }),
    ]);
    const tJson = (await tResp.json()) as { ok: boolean; targets?: Target[]; error?: string };
    if (!tJson.ok) throw new Error(tJson.error ?? "Failed to load targets");
    const nextTargets = tJson.targets ?? [];
    setTargets(nextTargets);
    const drafts: Record<string, string> = {};
    for (const row of nextTargets) drafts[row.assetClass] = String((row.targetWeight * 100).toFixed(2)).replace(/\.00$/, "");
    setTargetDrafts(drafts);

    const rJson = (await rResp.json()) as { ok: boolean; drift?: DriftRow[]; error?: string };
    if (!rJson.ok) throw new Error(rJson.error ?? "Failed to load rebalancing");
    setDrift(rJson.drift ?? []);

    const gJson = (await gResp.json()) as GuardrailsJson;
    if (!gJson.ok) throw new Error(gJson.error ?? "Failed to load guardrails");
    setStatus(gJson);
    if (gJson.settings) {
      setMaxSingleNamePct(String((gJson.settings.maxSingleNamePct * 100).toFixed(2)).replace(/\.00$/, ""));
      setMinCashFloorUsd(String(gJson.settings.minCashFloorUsd));
      setRouteTaxablePct(String((gJson.settings.routeTaxablePct * 100).toFixed(2)).replace(/\.00$/, ""));
      setRouteIraPct(String((gJson.settings.routeIraPct * 100).toFixed(2)).replace(/\.00$/, ""));
      setRoute529Pct(String((gJson.settings.route529Pct * 100).toFixed(2)).replace(/\.00$/, ""));
    }
  }, [includeSynthetic]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [load]);

  function updateTarget(assetClass: string, raw: string) {
    setTargetDrafts((prev) => ({ ...prev, [assetClass]: raw }));
    const pct = Number(raw);
    if (!Number.isFinite(pct)) return;
    setTargets((prev) => {
      const next = [...prev];
      const idx = next.findIndex((t) => t.assetClass === assetClass);
      const targetWeight = Math.max(0, pct / 100);
      if (idx >= 0) next[idx] = { assetClass, targetWeight };
      else next.push({ assetClass, targetWeight });
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const resp = await fetch("/api/targets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targets }),
      });
      const json = (await resp.json()) as { ok: boolean; error?: string };
      if (!json.ok) throw new Error(json.error ?? "Failed to save");
      const gResp = await fetch("/api/allocation/guardrails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maxSingleNamePct: Number(maxSingleNamePct) / 100,
          minCashFloorUsd: Number(minCashFloorUsd),
          routeTaxablePct: Number(routeTaxablePct) / 100,
          routeIraPct: Number(routeIraPct) / 100,
          route529Pct: Number(route529Pct) / 100,
        }),
      });
      const gJson = (await gResp.json()) as { ok: boolean; error?: string };
      if (!gJson.ok) throw new Error(gJson.error ?? "Failed to save guardrails");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        Advisory only. Caps, cash floor, and new-money routing never place orders.
      </p>
      {error ? <div className="rounded-xl bg-red-950/40 p-3 text-sm text-red-200">{error}</div> : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-zinc-300">
          Max single-name net-Δ %
          <input className={field} value={maxSingleNamePct} onChange={(e) => setMaxSingleNamePct(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-zinc-300">
          Min household cash $
          <input className={field} value={minCashFloorUsd} onChange={(e) => setMinCashFloorUsd(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-zinc-300">
          Taxable new-money %
          <input className={field} value={routeTaxablePct} onChange={(e) => setRouteTaxablePct(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-zinc-300">
          IRA new-money %
          <input className={field} value={routeIraPct} onChange={(e) => setRouteIraPct(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-zinc-300">
          529 new-money %
          <input className={field} value={route529Pct} onChange={(e) => setRoute529Pct(e.target.value)} />
        </label>
      </div>

      {status ? (
        <div className="flex flex-wrap gap-2 text-xs">
          <span className={"rounded-full px-2 py-1 " + (status.capBreached ? "bg-amber-500/20 text-amber-100" : "bg-zinc-800 text-zinc-200")}>
            {status.maxName
              ? `${status.maxName.symbol} ${(status.maxName.weight * 100).toFixed(1)}% of net-Δ`
              : "No single-name weight yet"}
            {status.capBreached ? " · over cap" : ""}
          </span>
          <span className={"rounded-full px-2 py-1 " + (status.cashFloorBreached ? "bg-amber-500/20 text-amber-100" : "bg-zinc-800 text-zinc-200")}>
            Cash {formatUsd2(status.cashUsd ?? 0, { mask: privacy.masked })}
            {status.cashFloorBreached ? " · below floor" : ""}
          </span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-zinc-200">
          <input type="checkbox" checked={includeSynthetic} onChange={(e) => setIncludeSynthetic(e.target.checked)} />
          Include synthetic (Delta) exposure
        </label>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-full bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save guardrails & targets"}
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-zinc-400 text-left text-zinc-300">
              <th className="py-2 pr-4 font-medium">Asset class</th>
              <th className="py-2 pr-4 text-right font-medium">Target %</th>
              <th className="py-2 pr-4 text-right font-medium">Current %</th>
              <th className="py-2 pr-4 text-right font-medium">Drift</th>
              <th className="py-2 pr-4 text-right font-medium">Suggested $ delta</th>
            </tr>
          </thead>
          <tbody>
            {drift.map((d) => (
              <tr key={d.assetClass} className="border-b border-white/15">
                <td className="py-2 pr-4 font-medium text-zinc-100">{d.assetClass}</td>
                <td className="py-2 pr-4 text-right">
                  <input
                    className={field}
                    value={targetDrafts[d.assetClass] ?? ""}
                    onChange={(e) => updateTarget(d.assetClass, e.target.value)}
                  />
                </td>
                <td className="py-2 pr-4 text-right tabular-nums text-zinc-200">{(d.currentWeight * 100).toFixed(2)}%</td>
                <td className="py-2 pr-4 text-right tabular-nums text-zinc-200">{(d.drift * 100).toFixed(2)}%</td>
                <td className="py-2 pr-4 text-right tabular-nums text-zinc-200">
                  {d.suggestedDeltaMarketValue >= 0 ? "+" : "-"}
                  {formatUsd2(Math.abs(d.suggestedDeltaMarketValue), { mask: privacy.masked })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
