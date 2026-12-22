"use client";

import { ChartHelpButton } from "@/app/components/tvchart/ChartHelpPopup";
import type { ChartHelpId } from "@/lib/charts/chartHelp";
import type { RsBadge } from "@/lib/charts/marketSurge/calc";
import { MARKET_SURGE_KEYS, type MarketSurgeKey, type MarketSurgeSettings } from "@/lib/charts/marketSurge/settings";

const TOGGLE_LABEL: Record<MarketSurgeKey, string> = {
  stats: "Header stats",
  rs: "RS line",
  earnings: "Earnings",
  volume: "IBD volume",
  swings: "Swing labels",
  pivot: "Pivot / +5% zone",
};

const TOGGLE_HELP: Record<MarketSurgeKey, ChartHelpId> = {
  stats: "msStats",
  rs: "msRs",
  earnings: "msEarnings",
  volume: "msVolume",
  swings: "msSwings",
  pivot: "msPivot",
};

function fmtPct(value: number | null, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(digits)}%`;
}

function fmtPlain(value: number | null, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

export function MarketSurgeStats({
  atrPct,
  offHighPct,
  volVsAvgPct,
  badges,
  showRs,
  epsDueDays,
  onHelp,
}: {
  atrPct: number | null;
  offHighPct: number | null;
  volVsAvgPct: number | null;
  badges: readonly RsBadge[];
  showRs: boolean;
  epsDueDays: number | null;
  onHelp: (id: ChartHelpId, target: HTMLElement) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-[11px] text-zinc-200" data-marketsurge-stats>
      <span className="inline-flex items-center gap-1 rounded border border-zinc-500 bg-zinc-900 px-1.5 py-0.5">
        21D ATR {fmtPlain(atrPct)}
        <ChartHelpButton id="msAtr" label="21D ATR %" onToggle={onHelp} />
      </span>
      <span className="inline-flex items-center gap-1 rounded border border-zinc-500 bg-zinc-900 px-1.5 py-0.5">
        Off 52W high {fmtPlain(offHighPct)}
        <ChartHelpButton id="msOffHigh" label="% Off 52W High" onToggle={onHelp} />
      </span>
      <span className="inline-flex items-center gap-1 rounded border border-zinc-500 bg-zinc-900 px-1.5 py-0.5">
        Vol vs 50D {fmtPct(volVsAvgPct, 0)}
        <ChartHelpButton id="msVolVsAvg" label="Vol vs 50D Avg %" onToggle={onHelp} />
      </span>
      {showRs ? (
        <span className="inline-flex items-center gap-1 rounded border border-zinc-500 bg-zinc-900 px-1.5 py-0.5">
          RS{" "}
          {badges
            .map((badge) => `${badge.window} ${badge.excessReturn == null ? "—" : fmtPct(badge.excessReturn * 100, 1)}`)
            .join("  ")}
          <ChartHelpButton id="msRsBadge" label="RS badges" onToggle={onHelp} />
        </span>
      ) : null}
      {epsDueDays != null ? (
        <span className="inline-flex items-center gap-1 rounded border border-amber-300/70 bg-zinc-900 px-1.5 py-0.5 text-amber-200">
          EPS Due: {epsDueDays} days
          <ChartHelpButton id="msEpsDue" label="EPS Due countdown" onToggle={onHelp} />
        </span>
      ) : null}
    </div>
  );
}

export function MarketSurgeSettings({
  settings,
  onChange,
  onHelp,
}: {
  settings: MarketSurgeSettings;
  onChange: (next: MarketSurgeSettings) => void;
  onHelp: (id: ChartHelpId, target: HTMLElement) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 pb-1.5" data-marketsurge-settings>
      {MARKET_SURGE_KEYS.map((key) => (
        <span key={key} className="inline-flex items-center gap-1">
          <button
            type="button"
            aria-pressed={settings[key]}
            onClick={() => onChange({ ...settings, [key]: !settings[key] })}
            className={
              "h-7 rounded border px-2 text-[10px] font-semibold " +
              (settings[key] ? "border-zinc-200 bg-zinc-800 text-zinc-50" : "border-zinc-400 bg-zinc-900 text-zinc-200")
            }
          >
            {TOGGLE_LABEL[key]}
          </button>
          <ChartHelpButton id={TOGGLE_HELP[key]} label={TOGGLE_LABEL[key]} onToggle={onHelp} />
        </span>
      ))}
      <ChartHelpButton id="msBuyZone" label="+5% buy zone" onToggle={onHelp} />
      <ChartHelpButton id="msVolSma" label="50-day average volume" onToggle={onHelp} />
    </div>
  );
}
