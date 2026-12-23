"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { CompareMetricsGrid } from "@/app/components/company/CompareMetricsGrid";
import { CompareValuationWarning } from "@/app/components/company/ValuationCheckBanner";
import { CompanyRangeChart } from "@/app/components/company/CompanyRangeChart";
import { CompanyRightRail } from "@/app/components/company/CompanyRightRail";
import { COMPANY_CARD, COMPANY_INPUT } from "@/app/components/company/companyUi";
import { PERF_PILL } from "@/app/performance/performanceUi";
import type { CompareColumnInput, CompareQuoteLite } from "@/lib/companyOverview/compareMetrics";
import {
  COMPARE_POPULAR,
  addCompareSymbol,
  comparePageHref,
  parseCompareSymbols,
  removeCompareSymbol,
} from "@/lib/companyOverview/compareSymbols";
import type { CompanyCompareRow } from "@/lib/companyOverview/loadCompanyCompare";
import type { PriceBar, RangeKey } from "@/lib/companyOverview/rangeReturns";
import { companyPageHref } from "@/lib/companyOverview/symbolRail";

type QuoteLite = CompareQuoteLite & { symbol: string };

export function ComparePageClient() {
  const search = useSearchParams();
  const router = useRouter();
  const symbols = useMemo(() => parseCompareSymbols(search.get("symbols")), [search]);
  const [draft, setDraft] = useState("");
  const [rows, setRows] = useState<CompanyCompareRow[]>([]);
  const [quotes, setQuotes] = useState<Record<string, QuoteLite>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<RangeKey>("1Y");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [book, setBook] = useState<string[]>([]);

  function setSymbols(next: string[]) {
    router.replace(comparePageHref(next), { scroll: false });
  }

  useEffect(() => {
    let cancel = false;
    void Promise.all([
      fetch("/api/charts/watchlist", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/positions", { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([watch, pos]) => {
        if (cancel) return;
        setWatchlist(Array.isArray(watch?.symbols) ? watch.symbols : []);
        const positions = (pos?.positions ?? []) as Array<{
          securityType?: string | null;
          symbol?: string | null;
          underlyingSymbol?: string | null;
          effectiveUnderlyingSymbol?: string | null;
        }>;
        const names = new Set<string>();
        for (const row of positions) {
          const raw =
            row.securityType === "option"
              ? row.effectiveUnderlyingSymbol ?? row.underlyingSymbol
              : row.symbol;
          if (raw) names.add(raw.toUpperCase());
        }
        setBook([...names]);
      })
      .catch(() => {
        if (!cancel) {
          setWatchlist([]);
          setBook([]);
        }
      });
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (symbols.length === 0) {
      setRows([]);
      setQuotes({});
      setError(null);
      return;
    }
    let cancel = false;
    setLoading(true);
    setError(null);
    void fetch(`/api/terminal/company-compare?symbols=${encodeURIComponent(symbols.join(","))}`, { cache: "no-store" })
      .then((r) => r.json() as Promise<{ ok?: boolean; rows?: CompanyCompareRow[]; error?: string }>)
      .then((json) => {
        if (cancel) return;
        if (!json.ok) throw new Error(json.error ?? "Compare unavailable");
        setRows(json.rows ?? []);
      })
      .catch((e) => {
        if (!cancel) {
          setRows([]);
          setError(e instanceof Error ? e.message : String(e));
        }
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    void fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols }),
    })
      .then((r) => r.json() as Promise<{ quotes?: Array<QuoteLite & { changePercent?: number | null; week52High?: number | null; week52Low?: number | null }> }>)
      .then((json) => {
        if (cancel) return;
        const next: Record<string, QuoteLite> = {};
        for (const quote of json.quotes ?? []) {
          next[quote.symbol.toUpperCase()] = {
            symbol: quote.symbol,
            last: quote.last ?? null,
            changePercent: quote.changePercent ?? null,
            week52High: quote.week52High ?? null,
            week52Low: quote.week52Low ?? null,
          };
        }
        setQuotes(next);
      })
      .catch(() => {
        if (!cancel) setQuotes({});
      });
    return () => {
      cancel = true;
    };
  }, [symbols.join(",")]);

  const primary = symbols[0] ?? "";
  const primaryRow = rows.find((row) => row.symbol === primary) ?? rows[0] ?? null;
  const extraSeries = symbols.slice(1).map((symbol) => ({
    symbol,
    bars: rows.find((row) => row.symbol === symbol)?.bars ?? [],
  }));
  const peers = primaryRow?.overview?.peers ?? [];
  const quickAdds = [...new Set([...peers, ...watchlist, ...book, ...COMPARE_POPULAR])].filter(
    (item) => !symbols.includes(item),
  );

  const columns: CompareColumnInput[] = symbols.map((symbol) => {
    const row = rows.find((item) => item.symbol === symbol);
    return {
      symbol,
      overview: row?.overview ?? null,
      financials: row?.financials ?? null,
      quote: quotes[symbol] ?? null,
      bars: row?.bars ?? [],
    };
  });

  const railBars: Array<PriceBar & { volume?: number | null }> = primaryRow?.bars ?? [];
  const railLast = (primary ? quotes[primary]?.last : null) ?? (railBars.length > 0 ? railBars[railBars.length - 1]!.close : null);

  return (
    <div className="flex w-full flex-col bg-[#0a0a0a] text-zinc-100 lg:min-h-0 lg:flex-1 lg:flex-row">
      <div className="min-w-0 flex-1 px-4 py-4 sm:px-6 lg:overflow-y-auto">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">Compare</h1>
            <p className="mt-1 text-sm text-zinc-300">Line up one to four underlyings. Slot 1 is the baseline for range-return spreads.</p>
          </div>
          {primary ? (
            <Link href={companyPageHref(primary)} className={PERF_PILL}>
              Open {primary}
            </Link>
          ) : null}
        </div>

        <div className={"mt-4 " + COMPANY_CARD}>
          <div className="text-sm font-semibold text-zinc-50">Tickers</div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {symbols.map((symbol, index) => (
              <span
                key={symbol}
                className="inline-flex items-center gap-2 rounded-full border border-zinc-400 bg-zinc-900 px-2.5 py-1 text-sm font-semibold text-zinc-50"
              >
                <span className="text-[11px] text-zinc-300">{index + 1}</span>
                {symbol}
                <button
                  type="button"
                  className="text-zinc-300 hover:text-zinc-50"
                  aria-label={`Remove ${symbol}`}
                  onClick={() => setSymbols(removeCompareSymbol(symbols, symbol))}
                >
                  ×
                </button>
              </span>
            ))}
            {symbols.length < 4 ? (
              <form
                className="flex items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setSymbols(addCompareSymbol(symbols, draft));
                  setDraft("");
                }}
              >
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="+ Add ticker"
                  aria-label="Add compare ticker"
                  className={COMPANY_INPUT + " max-w-[10rem]"}
                  style={{ colorScheme: "dark" }}
                />
                <button type="submit" className={PERF_PILL}>
                  Add
                </button>
              </form>
            ) : (
              <span className="text-xs text-zinc-300">Four slots filled.</span>
            )}
          </div>
          {symbols.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-300">Pick a ticker from the watchlist, book, or popular names to start.</p>
          ) : null}
          {quickAdds.length > 0 && symbols.length < 4 ? (
            <div className="mt-3">
              <div className="text-xs font-medium text-zinc-300">
                {peers.length > 0 ? `Branch out from ${primary} peers` : "Quick add"}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {quickAdds.slice(0, 16).map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={PERF_PILL}
                    onClick={() => setSymbols(addCompareSymbol(symbols, item))}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {error ? <p className="mt-3 text-sm text-amber-200">{error}</p> : null}
        {loading ? <p className="mt-3 text-sm text-zinc-300">Loading comparison…</p> : null}

        {symbols.length > 0 ? (
          <div className="mt-4">
            <CompanyRangeChart
              bars={primaryRow?.bars ?? []}
              range={range}
              onRangeChange={setRange}
              symbol={primary}
              extraSeries={extraSeries}
            />
          </div>
        ) : null}

        {symbols.length > 0 ? (
          <div className="mt-4 grid gap-4">
            <CompareValuationWarning
              rows={rows.map((row) => ({ symbol: row.symbol, check: row.overview?.valuationCheck }))}
            />
            <CompareMetricsGrid columns={columns} />
          </div>
        ) : null}
      </div>
      <CompanyRightRail
        symbol={primary || "PLTR"}
        overview={primaryRow?.overview ?? null}
        quote={
          primary
            ? {
                symbol: primary,
                last: railLast,
                close: null,
                change: null,
                changePercent: quotes[primary]?.changePercent ?? null,
                volume: null,
              }
            : null
        }
        bars={railBars}
        collapsed={railCollapsed}
        onToggle={() => setRailCollapsed((v) => !v)}
        compareMode
        compareSymbols={symbols}
        onAddCompare={(next) => setSymbols(addCompareSymbol(symbols, next))}
      />
    </div>
  );
}
