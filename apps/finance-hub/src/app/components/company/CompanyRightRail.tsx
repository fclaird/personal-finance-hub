"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { COMPANY_INPUT, COMPANY_LABEL } from "@/app/components/company/companyUi";
import { bookTickers } from "@/lib/charts/bookOverlay";
import { hiddenChartBookSymbols } from "@/lib/charts/chartBookFilter";
import { dayChange } from "@/lib/charts/symbolList";
import { combineBookAndWatchlist } from "@/lib/charts/symbolList";
import { CHANGE_TONE_COLOR, changeTone } from "@/lib/charts/symbolList";
import { comparePageHref } from "@/lib/companyOverview/compareSymbols";
import {
  companyPageHref,
  filterRailRows,
  jumpSymbolFromQuery,
  type CompanyTab,
} from "@/lib/companyOverview/symbolRail";
import { chartPageHref } from "@/lib/symbolPage";
import {
  formatMaybeInt,
  formatMaybeNumber,
  formatMaybePct,
  formatMaybeUsdCompact,
} from "@/lib/companyOverview/format";
import type { CompanyOverviewPayload } from "@/lib/companyOverview/types";
import { averageVolume30d, type PriceBar } from "@/lib/companyOverview/rangeReturns";
import { posNegClass } from "@/lib/terminal/colors";

type QuoteLite = {
  symbol: string;
  last: number | null;
  close: number | null;
  change: number | null;
  changePercent: number | null;
  volume: number | null;
  extendedPrice?: number | null;
};

type RailRow = {
  symbol: string;
  last: number | null;
  change: number | null;
  changePercent: number | null;
};

export function CompanyRightRail({
  symbol,
  tab,
  overview,
  quote,
  bars,
  collapsed,
  onToggle,
  selectMode = "navigate",
  onSelectSymbol,
  compareMode = false,
  compareSymbols = [],
  onAddCompare,
}: {
  symbol: string;
  tab?: CompanyTab;
  overview: CompanyOverviewPayload | null;
  quote: QuoteLite | null;
  bars: Array<PriceBar & { volume?: number | null }>;
  collapsed: boolean;
  onToggle: () => void;
  selectMode?: "navigate" | "preview";
  onSelectSymbol?: (symbol: string) => void;
  compareMode?: boolean;
  compareSymbols?: string[];
  onAddCompare?: (symbol: string) => void;
}) {
  const railTab = tab ?? "overview";
  const [query, setQuery] = useState("");
  const [book, setBook] = useState<string[]>([]);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [quotes, setQuotes] = useState<Map<string, QuoteLite>>(new Map());

  useEffect(() => {
    let cancel = false;
    void Promise.all([
      fetch("/api/positions", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/charts/watchlist", { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([pos, watch]) => {
        if (cancel) return;
        const positions = (pos?.positions ?? []) as Array<{
          securityType?: string | null;
          symbol?: string | null;
          underlyingSymbol?: string | null;
          effectiveUnderlyingSymbol?: string | null;
          accountId?: string | null;
        }>;
        const hidden = hiddenChartBookSymbols(positions, pos?.accounts ?? []);
        setBook(bookTickers(positions).filter((item) => !hidden.has(item)));
        setWatchlist(Array.isArray(watch?.symbols) ? watch.symbols : []);
      })
      .catch(() => {
        if (!cancel) {
          setBook([]);
          setWatchlist([]);
        }
      });
    return () => {
      cancel = true;
    };
  }, []);

  const combined = useMemo(
    () =>
      combineBookAndWatchlist(
        book.map((item) => ({ symbol: item })),
        watchlist.map((item) => ({ symbol: item })),
      ),
    [book, watchlist],
  );

  useEffect(() => {
    const symbols = combined.map((row) => row.symbol);
    if (symbols.length === 0) return;
    let cancel = false;
    void fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols }),
    })
      .then((r) => r.json() as Promise<{ quotes?: QuoteLite[] }>)
      .then((body) => {
        if (cancel) return;
        const next = new Map<string, QuoteLite>();
        for (const q of body.quotes ?? []) next.set(q.symbol.trim().toUpperCase(), q);
        setQuotes(next);
      })
      .catch(() => {
        if (!cancel) setQuotes(new Map());
      });
    return () => {
      cancel = true;
    };
  }, [combined]);

  const rows: RailRow[] = combined.map((entry) => {
    const q = quotes.get(entry.symbol);
    const change = q?.change ?? dayChange(q?.last ?? null, q?.close ?? null).dollars;
    const pct =
      q?.changePercent != null && Number.isFinite(q.changePercent)
        ? q.changePercent * 100
        : dayChange(q?.last ?? null, q?.close ?? null).percent;
    return { symbol: entry.symbol, last: q?.last ?? null, change, changePercent: pct };
  });
  const visible = filterRailRows(rows, query);

  const volAvg = averageVolume30d(bars.map((b) => b.volume ?? null));
  const volNow = quote?.volume ?? null;
  const volPct = volNow != null && volAvg != null && volAvg > 0 ? Math.min(100, (volNow / volAvg) * 100) : null;
  const stats = overview?.stats;
  const profile = overview?.profile;
  const last = quote?.last ?? null;
  const chg = quote?.change ?? null;
  const chgPct = quote?.changePercent != null ? quote.changePercent * 100 : null;
  const ext = quote?.extendedPrice ?? null;
  const extChg = ext != null && quote?.close != null ? ext - quote.close : null;
  const extPct = ext != null && quote?.close ? ((ext - quote.close) / quote.close) * 100 : null;
  const w52h = stats?.week52High ?? null;
  const w52l = stats?.week52Low ?? null;
  const rangePos =
    last != null && w52h != null && w52l != null && w52h > w52l ? ((last - w52l) / (w52h - w52l)) * 100 : null;

  return (
    <aside
      className={
        "flex shrink-0 flex-col border-zinc-500 bg-[#0a0a0a] " +
        (collapsed
          ? "w-full border-t lg:w-12 lg:border-l lg:border-t-0"
          : "w-full border-t lg:sticky lg:top-0 lg:h-[calc(100dvh-2.5rem)] lg:w-[300px] lg:border-l lg:border-t-0")
      }
    >
      {collapsed ? (
        <button
          type="button"
          onClick={onToggle}
          className="flex h-10 w-full items-center justify-center border-b border-zinc-600 bg-zinc-900 text-xs font-semibold text-zinc-100 lg:h-full lg:border-b-0 lg:[writing-mode:vertical-rl]"
        >
          Show list
        </button>
      ) : (
      <div className="flex items-center justify-between border-b border-zinc-600 px-3 py-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Watchlist & book</span>
        <button
          type="button"
          onClick={onToggle}
          className="rounded border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-100"
        >
          Hide
        </button>
      </div>
      )}
      {collapsed ? null : (
        <>
          <div className="max-h-72 overflow-y-auto lg:max-h-[42vh]">
            <form
              className="border-b border-zinc-700 p-2"
              onSubmit={(event) => {
                event.preventDefault();
                const next = jumpSymbolFromQuery(rows, query);
                if (!next) return;
                if (selectMode === "preview" && onSelectSymbol) {
                  onSelectSymbol(next);
                  return;
                }
                window.location.assign(companyPageHref(next, railTab));
              }}
            >
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to symbol"
                aria-label="Jump to symbol"
                className={COMPANY_INPUT}
                style={{ colorScheme: "dark" }}
              />
            </form>
            {visible.length === 0 ? (
              <p className="px-3 py-3 text-sm text-zinc-300">
                {query.trim() ? "No matching symbols." : "No book or watchlist symbols yet."}
              </p>
            ) : (
              <ul>
                {visible.map((row) => {
                  const tone = changeTone(row.changePercent);
                  const active = row.symbol === symbol;
                  return (
                    <li key={row.symbol} className="border-b border-zinc-800">
                      <div
                        className={
                          "grid grid-cols-[1fr_auto] gap-x-2 px-3 py-2 text-sm " +
                          (active ? "bg-zinc-800" : "hover:bg-zinc-900")
                        }
                      >
                        <Link
                          href={companyPageHref(row.symbol, railTab)}
                          onClick={(event) => {
                            if (selectMode === "preview" && onSelectSymbol) {
                              event.preventDefault();
                              onSelectSymbol(row.symbol);
                            }
                          }}
                          className="contents"
                        >
                          <span className="font-mono font-semibold text-zinc-50">{row.symbol}</span>
                          <span className="tabular-nums text-zinc-100">{formatMaybeNumber(row.last, 2)}</span>
                          <span className="tabular-nums" style={{ color: CHANGE_TONE_COLOR[tone] }}>
                            {row.change == null ? "—" : `${row.change > 0 ? "+" : ""}${row.change.toFixed(2)}`}
                          </span>
                          <span className="tabular-nums" style={{ color: CHANGE_TONE_COLOR[tone] }}>
                            {formatMaybePct(row.changePercent, 2, true)}
                          </span>
                        </Link>
                        <div className="col-span-2 mt-1 flex flex-wrap gap-2">
                          {compareMode && onAddCompare ? (
                            <button
                              type="button"
                              className="rounded border border-zinc-400 bg-zinc-900 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-100 disabled:opacity-40"
                              disabled={(compareSymbols ?? []).includes(row.symbol) || (compareSymbols ?? []).length >= 4}
                              onClick={() => onAddCompare(row.symbol)}
                            >
                              {(compareSymbols ?? []).includes(row.symbol) ? "In compare" : "+ Compare"}
                            </button>
                          ) : (
                            <Link
                              href={comparePageHref([row.symbol])}
                              className="rounded border border-zinc-400 bg-zinc-900 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-100"
                            >
                              Compare
                            </Link>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-zinc-600 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-300">Symbol summary</div>
            <div className="mt-2 font-mono text-lg font-semibold text-zinc-50">{symbol}</div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <Link href={companyPageHref(symbol)} className="font-semibold text-cyan-300 hover:underline">
                Open overview
              </Link>
              <Link href={comparePageHref([symbol])} className="font-semibold text-cyan-300 hover:underline">
                Compare
              </Link>
              <Link href={chartPageHref(symbol) ?? `/charts/${encodeURIComponent(symbol)}`} className="font-semibold text-cyan-300 hover:underline">
                Open chart
              </Link>
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-zinc-50">{formatMaybeNumber(last, 2)}</div>
            <div className={"text-sm tabular-nums " + posNegClass(chg)}>
              {chg == null ? "—" : `${chg > 0 ? "+" : ""}${chg.toFixed(2)}`}{" "}
              {formatMaybePct(chgPct, 2, true)}
            </div>
            {ext != null ? (
              <div className="mt-1 text-xs text-zinc-300">
                Extended {formatMaybeNumber(ext, 2)}{" "}
                <span className={posNegClass(extChg)}>
                  {extChg == null ? "" : `${extChg > 0 ? "+" : ""}${extChg.toFixed(2)}`} {formatMaybePct(extPct, 2, true)}
                </span>
              </div>
            ) : null}
            <div className="mt-3">
              <div className={COMPANY_LABEL}>Volume vs 30D avg</div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-zinc-800">
                <div className="h-full bg-cyan-400" style={{ width: `${volPct ?? 0}%` }} />
              </div>
              <div className="mt-1 text-xs tabular-nums text-zinc-300">
                {formatMaybeInt(volNow)} / {formatMaybeInt(volAvg)}
              </div>
            </div>
            {profile?.description ? (
              <p className="mt-3 line-clamp-4 text-xs leading-5 text-zinc-300">{profile.description}</p>
            ) : (
              <p className="mt-3 text-xs text-zinc-300">Key facts load with the company overview.</p>
            )}
            <dl className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
              <dt className="text-zinc-300">Market cap</dt>
              <dd className="text-right tabular-nums text-zinc-100">{formatMaybeUsdCompact(stats?.marketCap)}</dd>
              <dt className="text-zinc-300">P/E</dt>
              <dd className="text-right tabular-nums text-zinc-100">{formatMaybeNumber(stats?.peTtm, 1)}</dd>
              <dt className="text-zinc-300">Beta</dt>
              <dd className="text-right tabular-nums text-zinc-100">{formatMaybeNumber(stats?.beta, 2)}</dd>
              <dt className="text-zinc-300">Div yield</dt>
              <dd className="text-right tabular-nums text-zinc-100">{formatMaybePct(stats?.divYield, 2)}</dd>
              <dt className="text-zinc-300">Next earnings</dt>
              <dd className="text-right tabular-nums text-zinc-100">{overview?.earnings.nextDate ?? "—"}</dd>
            </dl>
            <div className="mt-3">
              <div className={COMPANY_LABEL}>52W range</div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-zinc-800">
                <div className="h-full bg-amber-400" style={{ width: `${rangePos ?? 0}%` }} />
              </div>
              <div className="mt-1 flex justify-between text-[11px] tabular-nums text-zinc-300">
                <span>{formatMaybeNumber(w52l, 2)}</span>
                <span>{formatMaybeNumber(w52h, 2)}</span>
              </div>
            </div>
            {overview?.earnings.history?.length ? (
              <div className="mt-3 flex items-center gap-1">
                <span className={COMPANY_LABEL}>EPS</span>
                {overview.earnings.history
                  .slice()
                  .reverse()
                  .map((print, i) => (
                    <span
                      key={`${print.period ?? i}`}
                      title={print.period ?? ""}
                      className={
                        "inline-block h-2.5 w-2.5 rounded-full " +
                        (print.result === "beat"
                          ? "bg-emerald-400"
                          : print.result === "miss"
                            ? "bg-rose-400"
                            : "bg-zinc-400")
                      }
                    />
                  ))}
              </div>
            ) : null}
          </div>
        </>
      )}
    </aside>
  );
}
