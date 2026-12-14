"use client";

import { useEffect, useRef, useState } from "react";

import { changeTone, CHANGE_TONE_COLOR, formatListChange, type ChangeMode, type DayChange } from "@/lib/charts/symbolList";
import type { ChartListTab } from "@/lib/charts/symbolList";
import { formatPx } from "@/lib/charts/format";

export type ListExtendedBadge = {
  phase: "premarket" | "afterHours";
  price: number;
  percent: number;
};

export type PanelRow = { symbol: string; extended: ListExtendedBadge | null } & DayChange;

export function ChartSidePanel({
  active,
  book,
  watchlist,
  tab,
  onTab,
  mode,
  onToggleMode,
  onPick,
  onAdd,
  onRemove,
}: {
  active: string;
  book: PanelRow[];
  watchlist: PanelRow[];
  tab: ChartListTab | null;
  onTab: (tab: ChartListTab) => void;
  mode: ChangeMode;
  onToggleMode: () => void;
  onPick: (symbol: string) => void;
  onAdd: (symbol: string) => void;
  onRemove: (symbol: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const rows = tab === "watchlist" ? watchlist : tab === "book" ? book : [];
  const rowKey = rows.map((row) => row.symbol).join("\n");

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tab, rowKey]);

  return (
    <aside className="flex w-full shrink-0 flex-col border-t border-zinc-700 bg-zinc-950 md:w-[260px] md:border-l md:border-t-0">
      <div className="flex border-b border-zinc-700">
        <TabButton active={tab === "book"} label="Book" onClick={() => onTab("book")} />
        <TabButton active={tab === "watchlist"} label="Watchlist" onClick={() => onTab("watchlist")} />
      </div>
      {tab === "watchlist" ? (
        <form
          className="flex gap-1 border-b border-zinc-800 p-2"
          onSubmit={(event) => {
            event.preventDefault();
            const symbol = draft.trim().toUpperCase();
            if (!symbol) return;
            onAdd(symbol);
            setDraft("");
          }}
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="Add ticker"
            placeholder="Add"
            className="h-8 min-w-0 flex-1 rounded border border-zinc-400 bg-zinc-900 px-2 text-sm text-zinc-100"
            style={{ colorScheme: "dark" }}
          />
          <button type="submit" className="h-8 rounded border border-zinc-400 bg-zinc-900 px-2 text-sm text-zinc-100">
            Add
          </button>
        </form>
      ) : null}
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-1">
        <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-300">Ticker</span>
        <button
          type="button"
          onClick={onToggleMode}
          className="text-[10px] font-medium uppercase tracking-wide text-zinc-300 hover:text-zinc-100"
          aria-label={mode === "percent" ? "Show dollar change" : "Show percent change"}
        >
          {mode === "percent" ? "Chg %" : "Chg $"}
        </button>
      </div>
      <ul className="max-h-48 overflow-y-auto md:max-h-none md:flex-1">
        {tab == null ? null : rows.length === 0 ? (
          <li className="px-3 py-3 text-sm text-zinc-300">{tab === "book" ? "No positions" : "Watchlist is empty"}</li>
        ) : (
          rows.map((row) => {
            const value = mode === "percent" ? row.percent : row.dollars;
            const tone = changeTone(value);
            const selected = row.symbol === active;
            return (
              <li key={row.symbol} className="flex items-center border-b border-zinc-800">
                <button
                  ref={selected ? activeRef : undefined}
                  type="button"
                  onClick={() => onPick(row.symbol)}
                  className={
                    "flex h-9 min-w-0 flex-1 items-center gap-1 px-2 text-left text-sm " +
                    (selected ? "bg-zinc-800 font-semibold text-zinc-100" : "text-zinc-100 hover:bg-zinc-900")
                  }
                >
                  <span className="min-w-0 flex-1 truncate">{row.symbol}</span>
                  {row.extended ? <ExtendedChip badge={row.extended} /> : null}
                  <span className="shrink-0 tabular-nums" style={{ color: CHANGE_TONE_COLOR[tone] }}>
                    {formatListChange(row, mode)}
                  </span>
                </button>
                {tab === "watchlist" ? (
                  <button
                    type="button"
                    aria-label={`Remove ${row.symbol}`}
                    onClick={() => onRemove(row.symbol)}
                    className="h-9 w-8 text-sm text-zinc-300 hover:text-zinc-100"
                  >
                    ×
                  </button>
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </aside>
  );
}

function ExtendedChip({ badge }: { badge: ListExtendedBadge }) {
  const tone = changeTone(badge.percent);
  const sign = badge.percent > 0 ? "+" : "";
  const label = badge.phase === "premarket" ? "Premarket" : "After hours";
  return (
    <span
      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-zinc-500 bg-zinc-900 px-1 py-0.5 text-[10px] leading-none"
      title={label}
    >
      {badge.phase === "premarket" ? <SunIcon /> : <MoonIcon />}
      <span className="tabular-nums text-zinc-100">{formatPx(badge.price)}</span>
      <span className="tabular-nums" style={{ color: CHANGE_TONE_COLOR[tone] }}>
        {sign}
        {badge.percent.toFixed(2)}%
      </span>
    </span>
  );
}

function SunIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3 shrink-0 text-zinc-200">
      <circle cx="8" cy="8" r="2.2" fill="currentColor" />
      <g stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
        <path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.4 3.4l1.3 1.3M11.3 11.3l1.3 1.3M3.4 12.6l1.3-1.3M11.3 4.7l1.3-1.3" />
      </g>
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3 w-3 shrink-0 text-zinc-200">
      <path fill="currentColor" d="M9.2 1.6a5.6 5.6 0 1 0 5.2 7.6 4.4 4.4 0 0 1-5.2-7.6z" />
    </svg>
  );
}

function TabButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={"h-9 flex-1 text-sm " + (active ? "border-b-2 border-zinc-200 font-semibold text-zinc-100" : "text-zinc-300 hover:text-zinc-100")}
    >
      {label}
    </button>
  );
}
