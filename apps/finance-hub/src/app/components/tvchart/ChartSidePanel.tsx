"use client";

import { useEffect, useRef, useState, type Ref } from "react";

import { changeTone, CHANGE_TONE_COLOR, combineBookAndWatchlist, formatListChange, type ChangeMode, type DayChange } from "@/lib/charts/symbolList";
import { formatPx } from "@/lib/charts/format";
import { patternAlertFlashBySymbol, patternAlertTone, type PatternAlertTone } from "@/lib/charts/patternHelp";
import type { PatternBookAlertView } from "@/app/components/tvchart/PatternBookAlertCard";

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
  mode,
  alerts = [],
  mutedAlerts = [],
  showMuted = false,
  onToggleMode,
  onPick,
  onAdd,
  onRemove,
  onPickAlert,
  onToggleShowMuted,
  onOpenMutePopup,
}: {
  active: string;
  book: PanelRow[];
  watchlist: PanelRow[];
  mode: ChangeMode;
  alerts?: readonly PatternBookAlertView[];
  mutedAlerts?: readonly PatternBookAlertView[];
  showMuted?: boolean;
  onToggleMode: () => void;
  onPick: (symbol: string) => void;
  onAdd: (symbol: string) => void;
  onRemove: (symbol: string) => void;
  onPickAlert?: (alert: PatternBookAlertView) => void;
  onToggleShowMuted?: () => void;
  onOpenMutePopup?: () => void;
}) {
  const [draft, setDraft] = useState("");
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const rows = combineBookAndWatchlist(book, watchlist);
  const rowKey = rows.map((row) => `${row.section}:${row.symbol}`).join("\n");
  const bookRows = rows.filter((row) => row.section === "book");
  const watchRows = rows.filter((row) => row.section === "watchlist");
  const flashBySymbol = patternAlertFlashBySymbol(alerts);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, rowKey]);

  return (
    <aside className="flex w-full shrink-0 flex-col border-t border-zinc-700 bg-zinc-950 md:w-[260px] md:border-l md:border-t-0">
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
        <SectionLabel>Book</SectionLabel>
        {bookRows.length === 0 ? (
          <li className="px-3 py-2 text-sm text-zinc-300">No positions</li>
        ) : (
          bookRows.map((entry) => (
            <TickerRow
              key={`book:${entry.symbol}`}
              row={entry.row}
              active={active}
              mode={mode}
              buttonRef={entry.symbol === active.trim().toUpperCase() ? activeRef : undefined}
              flash={flashBySymbol[entry.symbol.trim().toUpperCase()]}
              onPick={onPick}
            />
          ))
        )}
        <SectionLabel>Watchlist</SectionLabel>
        <li className="border-b border-zinc-800 p-2">
          <form
            className="flex gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              const next = draft.trim().toUpperCase();
              if (!next) return;
              onAdd(next);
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
        </li>
        {watchRows.length === 0 ? (
          <li className="px-3 py-2 text-sm text-zinc-300">Watchlist is empty</li>
        ) : (
          watchRows.map((entry) => (
            <TickerRow
              key={`watch:${entry.symbol}`}
              row={entry.row}
              active={active}
              mode={mode}
              buttonRef={entry.symbol === active.trim().toUpperCase() ? activeRef : undefined}
              flash={flashBySymbol[entry.symbol.trim().toUpperCase()]}
              onPick={onPick}
              onRemove={() => onRemove(entry.symbol)}
            />
          ))
        )}
        <SectionLabel>Alerts</SectionLabel>
        {alerts.length === 0 ? <li className="px-3 py-2 text-sm text-zinc-300">No live pattern alerts</li> : null}
        {alerts.map((alert) => {
          const tone = patternAlertTone(alert.direction, alert.target, alert.breakout);
          return (
            <li key={alert.patternId} className="border-b border-zinc-800">
              <button
                type="button"
                data-pattern-alert-row={alert.patternId}
                onClick={() => (onPickAlert ? onPickAlert(alert) : onPick(alert.symbol))}
                className={
                  "flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs text-zinc-100 hover:bg-zinc-900 " +
                  (tone === "bearish"
                    ? "pattern-alert-row-bearish"
                    : tone === "bullish"
                      ? "pattern-alert-row-bullish"
                      : "pattern-alert-row-neutral")
                }
              >
                <span
                  className={
                    "pattern-alert-flash h-2.5 w-2.5 shrink-0 rounded-full " +
                    (tone === "bearish" ? "bg-red-400" : tone === "bullish" ? "bg-emerald-400" : "bg-amber-300")
                  }
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate font-semibold">{alert.symbol}</span>
                <span className="truncate text-zinc-300">{alert.formation}</span>
                <span className="shrink-0 uppercase text-zinc-400">{alert.interval === "1wk" ? "1wk" : "1d"}</span>
              </button>
            </li>
          );
        })}
        {showMuted
          ? mutedAlerts.map((alert) => (
              <li key={`muted-${alert.patternId}`} className="border-b border-zinc-800">
                <button
                  type="button"
                  data-pattern-alert-row={alert.patternId}
                  onClick={() => (onPickAlert ? onPickAlert(alert) : onPick(alert.symbol))}
                  className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-900"
                >
                  <span className="min-w-0 flex-1 truncate font-semibold">{alert.symbol}</span>
                  <span className="truncate">{alert.formation}</span>
                  <span className="shrink-0 uppercase">Muted</span>
                </button>
              </li>
            ))
          : null}
        <li className="border-b border-zinc-800 p-2">
          <div className="flex flex-col gap-1">
            <button
              type="button"
              data-pattern-show-muted
              className="h-8 rounded border border-zinc-400 bg-zinc-900 px-2 text-left text-xs text-zinc-100"
              onClick={() => onToggleShowMuted?.()}
            >
              {showMuted ? "Hide muted patterns" : "Show muted patterns"}
            </button>
            <button
              type="button"
              data-pattern-mute-manage
              className="h-8 rounded border border-zinc-400 bg-zinc-900 px-2 text-left text-xs text-zinc-100"
              onClick={() => onOpenMutePopup?.()}
            >
              Manage muted patterns
            </button>
          </div>
        </li>
      </ul>
    </aside>
  );
}

function SectionLabel({ children }: { children: string }) {
  return (
    <li className="border-b border-zinc-700 bg-zinc-950 px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-zinc-300">
      {children}
    </li>
  );
}

function TickerRow({
  row,
  active,
  mode,
  buttonRef,
  flash,
  onPick,
  onRemove,
}: {
  row: PanelRow;
  active: string;
  mode: ChangeMode;
  buttonRef?: Ref<HTMLButtonElement>;
  flash?: PatternAlertTone;
  onPick: (symbol: string) => void;
  onRemove?: () => void;
}) {
  const value = mode === "percent" ? row.percent : row.dollars;
  const tone = changeTone(value);
  const selected = row.symbol.trim().toUpperCase() === active.trim().toUpperCase();
  const flashClass =
    flash === "bearish" ? "pattern-alert-row-bearish" : flash === "bullish" ? "pattern-alert-row-bullish" : flash === "neutral" ? "pattern-alert-row-neutral" : "";
  return (
    <li className="flex items-center border-b border-zinc-800">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => onPick(row.symbol)}
        data-pattern-alert-flash={flash ?? undefined}
        className={
          "flex h-9 min-w-0 flex-1 items-center gap-1 px-2 text-left text-sm " +
          flashClass +
          " " +
          (selected ? "bg-zinc-800 font-semibold text-zinc-100" : "text-zinc-100 hover:bg-zinc-900")
        }
      >
        {flash ? (
          <span
            className={
              "pattern-alert-flash h-2 w-2 shrink-0 rounded-full " +
              (flash === "bearish" ? "bg-red-400" : flash === "bullish" ? "bg-emerald-400" : "bg-amber-300")
            }
            aria-label={`${flash} pattern alert`}
          />
        ) : null}
        <span className="min-w-0 flex-1 truncate">{row.symbol}</span>
        {row.extended ? <ExtendedChip badge={row.extended} /> : null}
        <span className="shrink-0 tabular-nums" style={{ color: CHANGE_TONE_COLOR[tone] }}>
          {formatListChange(row, mode)}
        </span>
      </button>
      {onRemove ? (
        <button type="button" aria-label={`Remove ${row.symbol}`} onClick={onRemove} className="h-9 w-8 text-sm text-zinc-300 hover:text-zinc-100">
          ×
        </button>
      ) : null}
    </li>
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
