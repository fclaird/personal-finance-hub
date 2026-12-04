"use client";

import { useState } from "react";

import { changeTone, CHANGE_TONE_COLOR, formatListChange, type ChangeMode, type DayChange } from "@/lib/charts/symbolList";

export type PanelRow = { symbol: string } & DayChange;

export function ChartSidePanel({
  active,
  book,
  watchlist,
  mode,
  onToggleMode,
  onPick,
  onAdd,
  onRemove,
}: {
  active: string;
  book: PanelRow[];
  watchlist: PanelRow[];
  mode: ChangeMode;
  onToggleMode: () => void;
  onPick: (symbol: string) => void;
  onAdd: (symbol: string) => void;
  onRemove: (symbol: string) => void;
}) {
  const [tab, setTab] = useState<"book" | "watchlist">("book");
  const [draft, setDraft] = useState("");
  const rows = tab === "book" ? book : watchlist;

  return (
    <aside className="flex w-full shrink-0 flex-col border-t border-zinc-700 bg-zinc-950 md:w-[260px] md:border-l md:border-t-0">
      <div className="flex border-b border-zinc-700">
        <TabButton active={tab === "book"} label="Book" onClick={() => setTab("book")} />
        <TabButton active={tab === "watchlist"} label="Watchlist" onClick={() => setTab("watchlist")} />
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
        {rows.length === 0 ? (
          <li className="px-3 py-3 text-sm text-zinc-300">{tab === "book" ? "No positions" : "Watchlist is empty"}</li>
        ) : (
          rows.map((row) => {
            const value = mode === "percent" ? row.percent : row.dollars;
            const tone = changeTone(value);
            return (
              <li key={row.symbol} className="flex items-center border-b border-zinc-800">
                <button
                  type="button"
                  onClick={() => onPick(row.symbol)}
                  className={
                    "flex h-9 min-w-0 flex-1 items-center justify-between gap-2 px-3 text-left text-sm " +
                    (row.symbol === active ? "bg-zinc-800 font-semibold text-zinc-100" : "text-zinc-100 hover:bg-zinc-900")
                  }
                >
                  <span className="truncate">{row.symbol}</span>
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

function TabButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={
        "h-9 flex-1 text-sm " + (active ? "border-b-2 border-zinc-200 font-semibold text-zinc-100" : "text-zinc-300 hover:text-zinc-100")
      }
    >
      {label}
    </button>
  );
}
