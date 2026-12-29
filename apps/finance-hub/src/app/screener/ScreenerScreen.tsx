"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";

import Link from "next/link";

import { CompanyRightRail } from "@/app/components/company/CompanyRightRail";
import { comparePageHref } from "@/lib/companyOverview/compareSymbols";
import { PAGE_FRAME } from "@/app/components/pageFrame";
import type { PriceBar } from "@/lib/companyOverview/rangeReturns";
import type { CompanyOverviewPayload } from "@/lib/companyOverview/types";
import { MARKET_CAP_BAND_RULES } from "@/lib/screener/bands";
import { citationLines, formatCorrelation, formatMarketCap, formatPctPoints, formatRatio } from "@/lib/screener/display";
import { applyFilters, EMPTY_FILTERS } from "@/lib/screener/filter";
import { SCREENER_API, SCREENER_NAME, SCREENER_REFRESH_LIMIT } from "@/lib/screener/name";
import { screenerCsv } from "@/lib/screener/csv";
import { sourceLabel } from "@/lib/screener/sourcesMeta";
import type { Cited, CorrBand, CorrWindow, ScreenerFilters, ScreenerPageData, ScreenerRow, WarRating } from "@/lib/screener/types";
import { CORR_WINDOWS, WAR_RATINGS } from "@/lib/screener/types";

const control =
  "h-9 rounded-md border border-zinc-400 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-zinc-200 [color-scheme:dark]";
const label = "text-[11px] font-semibold uppercase tracking-wide text-zinc-300";
const button =
  "rounded-md border border-zinc-400 bg-zinc-950 px-3 py-1.5 text-sm font-semibold text-zinc-100 hover:bg-zinc-900";

type SortKey =
  | "ticker"
  | "name"
  | "sector"
  | "marketCap"
  | "peTrailing"
  | "peForward"
  | "peg"
  | "psTrailing"
  | "psForward"
  | "fwdEpsFy1"
  | "fwdPe"
  | "fwdRevFy1"
  | "fwdRevGrowthPct"
  | "fwdEbitdaFy1"
  | "impliedFwdFcf"
  | "impliedFwdFcfYieldPct"
  | "corrSpy"
  | "corrQqq"
  | "corrJoint"
  | "war"
  | "sizeRank";

type QuoteLite = {
  symbol: string;
  last: number | null;
  close: number | null;
  change: number | null;
  changePercent: number | null;
  volume: number | null;
  extendedPrice?: number | null;
};

function numOf(cited: Cited): number | null {
  return cited.valueNum;
}

function sortValue(row: ScreenerRow, key: SortKey, window: CorrWindow): string | number | null {
  switch (key) {
    case "ticker":
      return row.ticker;
    case "name":
      return row.name;
    case "sector":
      return row.sector.valueText;
    case "marketCap":
      return numOf(row.marketCap);
    case "peTrailing":
      return numOf(row.peTrailing);
    case "peForward":
      return numOf(row.peForward);
    case "peg":
      return numOf(row.peg);
    case "psTrailing":
      return numOf(row.psTrailing);
    case "psForward":
      return numOf(row.psForward);
    case "fwdEpsFy1":
      return numOf(row.fwdEpsFy1);
    case "fwdPe":
      return numOf(row.fwdPe);
    case "fwdRevFy1":
      return numOf(row.fwdRevFy1);
    case "fwdRevGrowthPct":
      return numOf(row.fwdRevGrowthPct);
    case "fwdEbitdaFy1":
      return numOf(row.fwdEbitdaFy1);
    case "impliedFwdFcf":
      return numOf(row.impliedFwdFcf);
    case "impliedFwdFcfYieldPct":
      return numOf(row.impliedFwdFcfYieldPct);
    case "corrSpy":
      return numOf(row.corrSpy[window]);
    case "corrQqq":
      return numOf(row.corrQqq[window]);
    case "corrJoint":
      return numOf(row.corrJoint[window]);
    case "war":
      return row.war.valueText;
    case "sizeRank":
      return row.sizeRank;
    default:
      return null;
  }
}

/** Keeps thead pinned inside the card and to the page scroller above it. */
function useLockScreenerHeader(frameRef: RefObject<HTMLDivElement | null>, watch: unknown) {
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const main = frame.closest("main");
    const thead = frame.querySelector("thead");
    if (!main || !thead) return;
    const group = thead.querySelector("tr.screener-groups");

    const sync = () => {
      const groupHeight = group?.getBoundingClientRect().height ?? 0;
      frame.style.setProperty("--screener-head-top", `${groupHeight}px`);
      const mainTop = main.getBoundingClientRect().top;
      const frameRect = frame.getBoundingClientRect();
      const headHeight = thead.getBoundingClientRect().height || 1;
      const overflow = mainTop - frameRect.top;
      const room = frameRect.bottom - mainTop - headHeight;
      const shift = overflow > 0 && room > 0 ? Math.min(overflow, room) : 0;
      const cardStuck = frame.scrollTop > 2;
      frame.style.setProperty("--screener-stick-shift", `${shift}px`);
      frame.classList.toggle("is-stuck", cardStuck || shift > 0);
    };

    sync();
    main.addEventListener("scroll", sync, { passive: true });
    frame.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    const observer = new ResizeObserver(sync);
    observer.observe(frame);
    observer.observe(thead);
    return () => {
      main.removeEventListener("scroll", sync);
      frame.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      observer.disconnect();
    };
  }, [frameRef, watch]);
}

function compareSort(a: string | number | null, b: string | number | null): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

export function ScreenerScreen({ initial = null }: { initial?: ScreenerPageData | null }) {
  const [data, setData] = useState<ScreenerPageData | null>(initial);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<ScreenerFilters>(EMPTY_FILTERS);
  const [scope, setScope] = useState<"household" | "sp500">("household");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("marketCap");
  const [sortAsc, setSortAsc] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [openCite, setOpenCite] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [presetName, setPresetName] = useState("");
  const [addTicker, setAddTicker] = useState("");
  const [busy, setBusy] = useState(false);
  const tableFrameRef = useRef<HTMLDivElement>(null);
  const compareFrameRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [overview, setOverview] = useState<CompanyOverviewPayload | null>(null);
  const [quote, setQuote] = useState<QuoteLite | null>(null);
  const [bars, setBars] = useState<Array<PriceBar & { volume?: number | null }>>([]);
  const consensusPolls = useRef(0);

  useEffect(() => {
    if (data) return;
    let cancelled = false;
    void (async () => {
      try {
        const resp = await fetch(SCREENER_API);
        const json = (await resp.json()) as ScreenerPageData & { ok?: boolean; error?: string };
        if (cancelled) return;
        if (!resp.ok || json.ok === false) {
          setError(json.error ?? "Screener could not load.");
          return;
        }
        setData(json);
        if (!preview && json.rows[0]?.ticker) setPreview(json.rows[0].ticker);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [data, preview]);

  useEffect(() => {
    if (!data || (data.forwardConsensus?.missing ?? 0) <= 0) return;
    if (consensusPolls.current >= 4) return;
    const timer = window.setTimeout(() => {
      consensusPolls.current += 1;
      void fetch(SCREENER_API)
        .then((resp) => resp.json() as Promise<ScreenerPageData & { ok?: boolean }>)
        .then((json) => {
          if (json.ok === false) return;
          setData(json);
        })
        .catch(() => undefined);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [data]);

  useEffect(() => {
    if (!preview) return;
    let cancel = false;
    void fetch(`/api/terminal/company-overview?symbol=${encodeURIComponent(preview)}`, { cache: "no-store" })
      .then((r) => r.json() as Promise<CompanyOverviewPayload & { ok?: boolean; error?: string }>)
      .then((json) => {
        if (!cancel) setOverview(json.ok === true ? json : null);
      })
      .catch(() => {
        if (!cancel) setOverview(null);
      });
    void fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols: [preview] }),
    })
      .then((r) => r.json() as Promise<{ quotes?: QuoteLite[] }>)
      .then((json) => {
        if (!cancel) setQuote(json.quotes?.[0] ?? null);
      })
      .catch(() => {
        if (!cancel) setQuote(null);
      });
    void fetch(`/api/charts/candles?symbol=${encodeURIComponent(preview)}&interval=1d`, { cache: "no-store" })
      .then((r) => r.json() as Promise<{ candles?: Array<{ time?: string | number; close?: number; volume?: number | null }> }>)
      .then((json) => {
        if (cancel) return;
        const next: Array<PriceBar & { volume?: number | null }> = [];
        for (const candle of json.candles ?? []) {
          const date =
            typeof candle.time === "string" && /^\d{4}-\d{2}-\d{2}/.test(candle.time)
              ? candle.time.slice(0, 10)
              : typeof candle.time === "number"
                ? new Date(candle.time * 1000).toISOString().slice(0, 10)
                : null;
          if (!date || !(typeof candle.close === "number" && candle.close > 0)) continue;
          next.push({ date, close: candle.close, volume: candle.volume });
        }
        setBars(next);
      })
      .catch(() => {
        if (!cancel) setBars([]);
      });
    return () => {
      cancel = true;
    };
  }, [preview]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const household = new Set((data.householdTickers ?? []).map((ticker) => ticker.toUpperCase()));
    const scoped = scope === "sp500" ? data.rows : data.rows.filter((row) => household.has(row.ticker.toUpperCase()));
    const matched = applyFilters(scoped, filters);
    const dir = sortAsc ? 1 : -1;
    return matched.slice().sort((a, b) => dir * compareSort(sortValue(a, sortKey, filters.corrWindow), sortValue(b, sortKey, filters.corrWindow)) || a.ticker.localeCompare(b.ticker));
  }, [data, filters, sortAsc, sortKey, scope]);

  useLockScreenerHeader(tableFrameRef, filtered.length);
  useLockScreenerHeader(compareFrameRef, selected.length);

  async function post(body: unknown) {
    setBusy(true);
    setNotice(null);
    try {
      const resp = await fetch(SCREENER_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await resp.json()) as ScreenerPageData & { ok?: boolean; error?: string; refresh?: { deferred: string[]; attempts: Array<{ status: string; detail?: string; source: string; ticker: string }> } };
      if (!resp.ok || json.ok === false) {
        setNotice(json.error ?? "Request failed.");
        if (json.rows) setData(json);
        return;
      }
      setData(json);
      if (json.refresh) {
        const failed = json.refresh.attempts.filter((attempt) => attempt.status === "failed");
        const skipped = json.refresh.attempts.filter((attempt) => attempt.status === "skipped");
        const bits = [`Refreshed ${json.refresh.attempts.length ? "with source results below" : "nothing"}.`];
        if (json.refresh.deferred.length) bits.push(`${json.refresh.deferred.length} tickers waited because a refresh is capped at ${SCREENER_REFRESH_LIMIT}.`);
        if (skipped.length) bits.push(`${skipped.length} source calls were skipped (missing key or not connected).`);
        if (failed.length) bits.push(`${failed.length} source calls returned nothing and left the cell on its last cited value, or blank.`);
        setNotice(bits.join(" "));
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc((value) => !value);
    else {
      setSortKey(key);
      setSortAsc(key === "ticker" || key === "name" || key === "sector" || key === "war");
    }
  }

  function downloadCsv() {
    const csv = screenerCsv(filtered, filters.corrWindow);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "screener.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const railSymbol = preview ?? filtered[0]?.ticker ?? data?.rows[0]?.ticker ?? "PLTR";
  const rail = (
    <CompanyRightRail
      symbol={railSymbol}
      overview={overview}
      quote={quote}
      bars={bars}
      collapsed={railCollapsed}
      onToggle={() => setRailCollapsed((value) => !value)}
      selectMode="preview"
      onSelectSymbol={(symbol) => setPreview(symbol)}
    />
  );

  if (error) {
    return (
      <div className="flex w-full flex-col bg-[#0a0a0a] lg:flex-row">
        <div className={PAGE_FRAME}>
          <h1 className="text-2xl font-semibold text-zinc-100">{SCREENER_NAME}</h1>
          <p className="text-sm text-zinc-300">{error}</p>
        </div>
        {rail}
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex w-full flex-col bg-[#0a0a0a] lg:flex-row">
        <div className={PAGE_FRAME}>
          <h1 className="text-2xl font-semibold text-zinc-100">{SCREENER_NAME}</h1>
          <p className="text-sm text-zinc-300">Loading cited figures.</p>
        </div>
        {rail}
      </div>
    );
  }

  const sectors = [...new Set(data.rows.map((row) => row.sector.valueText).filter((value): value is string => Boolean(value)))].sort();
  const compared = data.rows.filter((row) => selected.includes(row.ticker));
  const activePreset = data.presets.find((preset) => JSON.stringify(preset.filters) === JSON.stringify(filters));

  return (
    <div className="flex w-full flex-col bg-[#0a0a0a] lg:min-h-0 lg:flex-1 lg:flex-row">
    <div className={`${PAGE_FRAME} lg:min-h-0 lg:overflow-y-auto`}>
      <style>{`@media print { .screener-no-print { display: none !important; } .screener-cite { display: block !important; color: #111 !important; } body, main { background: #fff !important; color: #111 !important; height: auto !important; overflow: visible !important; } }`}</style>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-100 print:text-black">{data.name}</h1>
          <p className="mt-1 max-w-3xl text-sm text-zinc-300 print:text-black">
            Analysis only. A cell stays blank unless a source and an as-of date are on file. Forward P/E and forward P/S are consensus estimates.
            FY+1E figures come from cached FMP annual consensus, with Yahoo +1y as the fallback. Implied FCF (modeled) is Consensus Rev × Trailing SEC FCF Margin.
            Correlation bands use the absolute value: H ≥ 0.50, M 0.25–0.49, L below 0.25.
          </p>
        </div>
        <div className="screener-no-print flex flex-wrap gap-2">
          <button type="button" className={button} onClick={downloadCsv}>Export CSV</button>
          <button type="button" className={button} onClick={() => window.print()}>Print</button>
          <Link
            href={comparePageHref(selected.slice(0, 4))}
            className={button + (selected.length === 0 ? " pointer-events-none opacity-40" : "")}
            aria-disabled={selected.length === 0}
          >
            Compare ({Math.min(selected.length, 4)})
          </Link>
        </div>
      </header>

      <div className="screener-no-print flex flex-wrap gap-2">
        <button
          type="button"
          className={
            scope === "household"
              ? "rounded-md border border-zinc-200 bg-zinc-100 px-3 py-1.5 text-sm font-semibold text-zinc-950"
              : button
          }
          onClick={() => setScope("household")}
        >
          Household book + watchlist
        </button>
        <button
          type="button"
          className={
            scope === "sp500"
              ? "rounded-md border border-zinc-200 bg-zinc-100 px-3 py-1.5 text-sm font-semibold text-zinc-950"
              : button
          }
          onClick={() => setScope("sp500")}
        >
          S&P 500
        </button>
      </div>
      <p className="text-sm text-zinc-300 print:text-black">
        {scope === "household"
          ? `Household holdings and app watchlists (${(data.householdTickers ?? []).length} names). Refresh stays inside the ${SCREENER_REFRESH_LIMIT}-ticker cap.`
          : `Universe: ${data.universe.sp500Count} S&P 500 constituents from Wikipedia, revision ${data.universe.sp500RevisionTimestamp.slice(0, 10)}.`}
      </p>
      {notice ? <p className="screener-no-print text-sm text-zinc-200">{notice}</p> : null}
      <p className="hidden text-sm print:block">Screen: {activePreset?.name ?? "Custom filters"}. {filtered.length} rows. Printed for household review.</p>

      <section className="screener-no-print flex flex-col gap-4 rounded-lg border border-zinc-400 bg-zinc-950 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className={label}>Saved screen</span>
            <select
              className={control}
              value={activePreset?.id ?? ""}
              onChange={(event) => {
                const preset = data.presets.find((item) => item.id === event.target.value);
                if (preset) setFilters(preset.filters);
              }}
            >
              <option value="">Custom</option>
              {data.presets.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.name}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>Save current as</span>
            <input className={control} value={presetName} onChange={(event) => setPresetName(event.target.value)} />
          </label>
          <button type="button" className={button} disabled={busy} onClick={() => void post({ op: "savePreset", name: presetName, filters })}>Save screen</button>
          <button type="button" className={button} onClick={() => setFilters(EMPTY_FILTERS)}>Clear filters</button>
          <label className="flex items-center gap-2 text-sm text-zinc-100">
            <input
              type="checkbox"
              checked={!filters.requireCited}
              onChange={(event) => setFilters({ ...filters, requireCited: !event.target.checked })}
            />
            Show S&P 500 names with no figures yet
          </label>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className={label}>Sector</legend>
          <div className="flex flex-wrap gap-2">
            {sectors.map((sector) => (
              <label key={sector} className="flex items-center gap-1 text-sm text-zinc-100">
                <input
                  type="checkbox"
                  checked={filters.sectors.includes(sector)}
                  onChange={(event) => {
                    const sectorsNext = event.target.checked ? [...filters.sectors, sector] : filters.sectors.filter((item) => item !== sector);
                    setFilters({ ...filters, sectors: sectorsNext });
                  }}
                />
                {sector}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className={label}>Market cap band</legend>
          <div className="flex flex-wrap gap-2">
            {MARKET_CAP_BAND_RULES.map((band) => (
              <label key={band.id} className="flex items-center gap-1 text-sm text-zinc-100">
                <input
                  type="checkbox"
                  checked={filters.marketCapBands.includes(band.id)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...filters.marketCapBands, band.id]
                      : filters.marketCapBands.filter((item) => item !== band.id);
                    setFilters({ ...filters, marketCapBands: next });
                  }}
                />
                {band.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className={label}>Correlation</span>
            <select className={control} value={filters.corrTarget} onChange={(event) => setFilters({ ...filters, corrTarget: event.target.value as ScreenerFilters["corrTarget"] })}>
              <option value="spy">SPY</option>
              <option value="qqq">QQQ</option>
              <option value="joint">Joint</option>
              <option value="both">SPY and QQQ</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>Window</span>
            <select className={control} value={filters.corrWindow} onChange={(event) => setFilters({ ...filters, corrWindow: event.target.value as CorrWindow })}>
              {CORR_WINDOWS.map((window) => (
                <option key={window} value={window}>{window}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>Band</span>
            <select className={control} value={filters.corrBand ?? ""} onChange={(event) => setFilters({ ...filters, corrBand: (event.target.value || null) as CorrBand | null })}>
              <option value="">Any</option>
              <option value="H">H ≥ 0.50</option>
              <option value="M">M 0.25–0.49</option>
              <option value="L">L &lt; 0.25</option>
            </select>
          </label>
          <NumberField label="Corr min" value={filters.corrMin} onChange={(corrMin) => setFilters({ ...filters, corrMin })} />
          <NumberField label="Corr max" value={filters.corrMax} onChange={(corrMax) => setFilters({ ...filters, corrMax })} />
          <NumberField label="Size rank ≤" value={filters.sizeRankMax} onChange={(sizeRankMax) => setFilters({ ...filters, sizeRankMax })} />
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <NumberField label="Trail P/E min" value={filters.peTrailingMin} onChange={(peTrailingMin) => setFilters({ ...filters, peTrailingMin })} />
          <NumberField label="Trail P/E max" value={filters.peTrailingMax} onChange={(peTrailingMax) => setFilters({ ...filters, peTrailingMax })} />
          <NumberField label="Fwd P/E min" value={filters.peForwardMin} onChange={(peForwardMin) => setFilters({ ...filters, peForwardMin })} />
          <NumberField label="Fwd P/E max" value={filters.peForwardMax} onChange={(peForwardMax) => setFilters({ ...filters, peForwardMax })} />
          <NumberField label="PEG min" value={filters.pegMin} onChange={(pegMin) => setFilters({ ...filters, pegMin })} />
          <NumberField label="PEG max" value={filters.pegMax} onChange={(pegMax) => setFilters({ ...filters, pegMax, pegMaxInclusive: true })} />
          <NumberField label="Trail P/S min" value={filters.psTrailingMin} onChange={(psTrailingMin) => setFilters({ ...filters, psTrailingMin })} />
          <NumberField label="Trail P/S max" value={filters.psTrailingMax} onChange={(psTrailingMax) => setFilters({ ...filters, psTrailingMax })} />
          <NumberField label="Fwd P/S min" value={filters.psForwardMin} onChange={(psForwardMin) => setFilters({ ...filters, psForwardMin })} />
          <NumberField label="Fwd P/S max" value={filters.psForwardMax} onChange={(psForwardMax) => setFilters({ ...filters, psForwardMax })} />
        </div>

        <details className="rounded-md border border-zinc-400 p-3" open={advancedOpen} onToggle={(event) => setAdvancedOpen((event.target as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer text-sm font-semibold text-zinc-100">Advanced / Research columns</summary>
          <div className="mt-3 flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <NumberField label="Fwd EPS min" value={filters.fwdEpsMin} onChange={(fwdEpsMin) => setFilters({ ...filters, fwdEpsMin })} />
          <NumberField label="Fwd EPS max" value={filters.fwdEpsMax} onChange={(fwdEpsMax) => setFilters({ ...filters, fwdEpsMax })} />
          <NumberField label="FY+1E P/E min" value={filters.fwdPeMin} onChange={(fwdPeMin) => setFilters({ ...filters, fwdPeMin })} />
          <NumberField label="FY+1E P/E max" value={filters.fwdPeMax} onChange={(fwdPeMax) => setFilters({ ...filters, fwdPeMax })} />
          <NumberField label="Fwd Rev min" value={filters.fwdRevMin} onChange={(fwdRevMin) => setFilters({ ...filters, fwdRevMin })} />
          <NumberField label="Fwd Rev max" value={filters.fwdRevMax} onChange={(fwdRevMax) => setFilters({ ...filters, fwdRevMax })} />
          <NumberField label="Fwd Rev gr min" value={filters.fwdRevGrowthMin} onChange={(fwdRevGrowthMin) => setFilters({ ...filters, fwdRevGrowthMin })} />
          <NumberField label="Fwd Rev gr max" value={filters.fwdRevGrowthMax} onChange={(fwdRevGrowthMax) => setFilters({ ...filters, fwdRevGrowthMax })} />
          <NumberField label="Fwd EBITDA min" value={filters.fwdEbitdaMin} onChange={(fwdEbitdaMin) => setFilters({ ...filters, fwdEbitdaMin })} />
          <NumberField label="Fwd EBITDA max" value={filters.fwdEbitdaMax} onChange={(fwdEbitdaMax) => setFilters({ ...filters, fwdEbitdaMax })} />
          <NumberField label="Impl FCF min" value={filters.impliedFcfMin} onChange={(impliedFcfMin) => setFilters({ ...filters, impliedFcfMin })} />
          <NumberField label="Impl FCF max" value={filters.impliedFcfMax} onChange={(impliedFcfMax) => setFilters({ ...filters, impliedFcfMax })} />
          <NumberField label="Impl FCF yld min" value={filters.impliedFcfYieldMin} onChange={(impliedFcfYieldMin) => setFilters({ ...filters, impliedFcfYieldMin })} />
          <NumberField label="Impl FCF yld max" value={filters.impliedFcfYieldMax} onChange={(impliedFcfYieldMax) => setFilters({ ...filters, impliedFcfYieldMax })} />
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className={label}>War exposure</legend>
          <div className="flex flex-wrap gap-2">
            {WAR_RATINGS.map((rating) => (
              <label key={rating} className="flex items-center gap-1 text-sm text-zinc-100">
                <input
                  type="checkbox"
                  checked={filters.warExposure.includes(rating)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...filters.warExposure, rating]
                      : filters.warExposure.filter((item) => item !== rating);
                    setFilters({ ...filters, warExposure: next });
                  }}
                />
                {rating}
              </label>
            ))}
          </div>
        </fieldset>
          </div>
        </details>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className={label}>Add ticker</span>
            <input className={control} value={addTicker} onChange={(event) => setAddTicker(event.target.value.toUpperCase())} placeholder="TICKER" />
          </label>
          <button type="button" className={button} disabled={busy} onClick={() => void post({ op: "addTicker", ticker: addTicker }).then(() => setAddTicker(""))}>Add</button>
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => void post({ op: "refresh", tickers: selected.length ? selected : filtered.slice(0, SCREENER_REFRESH_LIMIT).map((row) => row.ticker) })}
          >
            Refresh {selected.length ? "selected" : `first ${Math.min(SCREENER_REFRESH_LIMIT, filtered.length)}`}
          </button>
          <span className="text-xs text-zinc-300">A refresh reads free sources and does not place orders. Cap {SCREENER_REFRESH_LIMIT} names.</span>
        </div>
      </section>

      <p className="text-sm text-zinc-300 print:text-black">
        {filtered.length} of {data.rows.length} names. Superscript 1 is a single source. ≠ means another source differs by more than 5%. Hover or click a figure for the source and as-of date.
        {" "}{data.joint.note}
      </p>

      <div ref={tableFrameRef} className="screener-frame max-h-[min(70vh,calc(100dvh-2.5rem))] shrink-0 overflow-auto rounded-lg border print:max-h-none print:overflow-visible">
        <table className="screener-table text-sm">
          <thead>
            <tr className="screener-groups">
              <th className="px-2 pt-2" colSpan={6}>Company</th>
              <th className="screener-split px-2 pt-2" colSpan={5}>Valuation</th>
              <th className="screener-split px-2 pt-2" colSpan={2}>Fundamentals</th>
              {advancedOpen ? <th className="screener-split px-2 pt-2" colSpan={7}>Forward consensus</th> : null}
              <th className="screener-split px-2 pt-2" colSpan={3}>Correlation</th>
              <th className="px-2 pt-2" colSpan={advancedOpen ? 2 : 1} />
            </tr>
            <tr>
              <th className="screener-pin screener-pin-check p-2" />
              <SortHead label="Ticker" active={sortKey === "ticker"} onClick={() => toggleSort("ticker")} pin="ticker" />
              <SortHead label="Name" active={sortKey === "name"} onClick={() => toggleSort("name")} />
              <SortHead label="Sector" active={sortKey === "sector"} onClick={() => toggleSort("sector")} />
              <th className="p-2">Industry</th>
              <SortHead label="Mkt cap" active={sortKey === "marketCap"} onClick={() => toggleSort("marketCap")} />
              <SortHead label="Trail P/E" active={sortKey === "peTrailing"} onClick={() => toggleSort("peTrailing")} split />
              <SortHead label="Fwd P/E" active={sortKey === "peForward"} onClick={() => toggleSort("peForward")} />
              <SortHead label="PEG" active={sortKey === "peg"} onClick={() => toggleSort("peg")} />
              <SortHead label="Trail P/S" active={sortKey === "psTrailing"} onClick={() => toggleSort("psTrailing")} />
              <SortHead label="Fwd P/S" active={sortKey === "psForward"} onClick={() => toggleSort("psForward")} />
              <th className="screener-split p-2">Rev TTM</th>
              <th className="p-2">EPS TTM</th>
              {advancedOpen ? (
                <>
              <SortHead label="Fwd EPS" title="Fwd EPS (FY+1E)" active={sortKey === "fwdEpsFy1"} onClick={() => toggleSort("fwdEpsFy1")} split />
              <SortHead label="Fwd P/E" title="Last price / FY+1E consensus EPS" active={sortKey === "fwdPe"} onClick={() => toggleSort("fwdPe")} />
              <SortHead label="Fwd Rev" title="Fwd Rev (FY+1E)" active={sortKey === "fwdRevFy1"} onClick={() => toggleSort("fwdRevFy1")} />
              <SortHead label="Rev gr %" title="Fwd Rev Growth %" active={sortKey === "fwdRevGrowthPct"} onClick={() => toggleSort("fwdRevGrowthPct")} />
              <SortHead label="Fwd EBITDA" title="Fwd EBITDA (FY+1E)" active={sortKey === "fwdEbitdaFy1"} onClick={() => toggleSort("fwdEbitdaFy1")} />
              <SortHead label="Impl FCF" title="Implied FCF (modeled): Consensus Rev × Trailing SEC FCF Margin" active={sortKey === "impliedFwdFcf"} onClick={() => toggleSort("impliedFwdFcf")} />
              <SortHead label="Impl yld %" title="Implied Fwd FCF Yield % (modeled)" active={sortKey === "impliedFwdFcfYieldPct"} onClick={() => toggleSort("impliedFwdFcfYieldPct")} />
                </>
              ) : null}
              <SortHead label="SPY" active={sortKey === "corrSpy"} onClick={() => toggleSort("corrSpy")} split />
              <SortHead label="QQQ" active={sortKey === "corrQqq"} onClick={() => toggleSort("corrQqq")} />
              <SortHead label="Book" title="Corr to household book" active={sortKey === "corrJoint"} onClick={() => toggleSort("corrJoint")} />
              {advancedOpen ? <SortHead label="War" active={sortKey === "war"} onClick={() => toggleSort("war")} /> : null}
              <th className="p-2">Why it matched</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => (
              <tr
                key={row.ticker}
                data-selected={selected.includes(row.ticker) || preview === row.ticker ? "true" : "false"}
                className="align-top"
                onClick={() => setPreview(row.ticker)}
              >
                <td className="screener-pin screener-pin-check p-2">
                  <input
                    className="screener-no-print"
                    type="checkbox"
                    checked={selected.includes(row.ticker)}
                    aria-label={`Select ${row.ticker}`}
                    onChange={(event) => {
                      setSelected((current) => (event.target.checked ? [...current, row.ticker] : current.filter((item) => item !== row.ticker)));
                    }}
                  />
                </td>
                <td className="screener-pin screener-pin-ticker p-2 font-mono">
                  <button type="button" className="font-mono text-cyan-300 hover:underline" onClick={() => setPreview(row.ticker)}>
                    {row.ticker}
                  </button>
                  <Link href={comparePageHref([row.ticker])} className="ml-2 text-[11px] font-semibold text-zinc-300 hover:text-zinc-50">
                    Compare
                  </Link>
                </td>
                <td className="p-2">{row.name ?? "—"}</td>
                <td className="p-2"><Cite id={`${row.ticker}:sector`} open={openCite} setOpen={setOpenCite} cited={row.sector} text={row.sector.valueText ?? "—"} /></td>
                <td className="p-2"><Cite id={`${row.ticker}:ind`} open={openCite} setOpen={setOpenCite} cited={row.industry} text={row.industry.valueText ?? "—"} /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:cap`} open={openCite} setOpen={setOpenCite} cited={row.marketCap} text={formatMarketCap(row.marketCap.valueNum, row.marketCap.source === "report:2026-11-12-close" && typeof row.marketCap.meta?.marketCapText === "string" ? row.marketCap.meta.marketCapText : null)} /></td>
                <td className="screener-split p-2 font-mono"><Cite id={`${row.ticker}:pet`} open={openCite} setOpen={setOpenCite} cited={row.peTrailing} text={formatRatio(row.peTrailing.valueNum)} /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:pef`} open={openCite} setOpen={setOpenCite} cited={row.peForward} text={formatRatio(row.peForward.valueNum)} estimate /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:peg`} open={openCite} setOpen={setOpenCite} cited={row.peg} text={formatRatio(row.peg.valueNum)} /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:pst`} open={openCite} setOpen={setOpenCite} cited={row.psTrailing} text={formatRatio(row.psTrailing.valueNum)} /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:psf`} open={openCite} setOpen={setOpenCite} cited={row.psForward} text={formatRatio(row.psForward.valueNum)} estimate /></td>
                <td className="screener-split p-2 font-mono"><Cite id={`${row.ticker}:rev`} open={openCite} setOpen={setOpenCite} cited={row.revenueTtm} text={formatMarketCap(row.revenueTtm.valueNum)} /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:eps`} open={openCite} setOpen={setOpenCite} cited={row.epsTtm} text={formatRatio(row.epsTtm.valueNum)} /></td>
                {advancedOpen ? (
                  <>
                <td className="screener-split p-2 font-mono"><Cite id={`${row.ticker}:feps`} open={openCite} setOpen={setOpenCite} cited={row.fwdEpsFy1} text={formatRatio(row.fwdEpsFy1.valueNum)} estimate /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:fpe`} open={openCite} setOpen={setOpenCite} cited={row.fwdPe} text={formatRatio(row.fwdPe.valueNum)} estimate /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:frev`} open={openCite} setOpen={setOpenCite} cited={row.fwdRevFy1} text={formatMarketCap(row.fwdRevFy1.valueNum)} estimate /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:fgr`} open={openCite} setOpen={setOpenCite} cited={row.fwdRevGrowthPct} text={formatPctPoints(row.fwdRevGrowthPct.valueNum)} estimate /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:febitda`} open={openCite} setOpen={setOpenCite} cited={row.fwdEbitdaFy1} text={formatMarketCap(row.fwdEbitdaFy1.valueNum)} estimate /></td>
                <td className="p-2 font-mono">
                  <Cite
                    id={`${row.ticker}:iffcf`}
                    open={openCite}
                    setOpen={setOpenCite}
                    cited={row.impliedFwdFcf}
                    text={formatMarketCap(row.impliedFwdFcf.valueNum)}
                    modeled
                    note="Implied FCF (modeled): Consensus Rev × Trailing SEC FCF Margin. Not Street FCF consensus."
                  />
                </td>
                <td className="p-2 font-mono">
                  <Cite
                    id={`${row.ticker}:ifyld`}
                    open={openCite}
                    setOpen={setOpenCite}
                    cited={row.impliedFwdFcfYieldPct}
                    text={formatPctPoints(row.impliedFwdFcfYieldPct.valueNum)}
                    modeled
                    note="Implied FCF (modeled): Consensus Rev × Trailing SEC FCF Margin. Not Street FCF consensus."
                  />
                </td>
                  </>
                ) : null}
                <td className="screener-split p-2 font-mono"><Cite id={`${row.ticker}:spy`} open={openCite} setOpen={setOpenCite} cited={row.corrSpy[filters.corrWindow]} text={formatCorrelation(row.corrSpy[filters.corrWindow].valueNum)} /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:qqq`} open={openCite} setOpen={setOpenCite} cited={row.corrQqq[filters.corrWindow]} text={formatCorrelation(row.corrQqq[filters.corrWindow].valueNum)} /></td>
                <td className="p-2 font-mono"><Cite id={`${row.ticker}:joint`} open={openCite} setOpen={setOpenCite} cited={row.corrJoint[filters.corrWindow]} text={formatCorrelation(row.corrJoint[filters.corrWindow].valueNum)} note={row.corrJoint[filters.corrWindow].valueNum == null ? data.joint.note : null} /></td>
                {advancedOpen ? (
                <td className="p-2">
                  <Cite id={`${row.ticker}:war`} open={openCite} setOpen={setOpenCite} cited={row.war} text={row.war.valueText ?? "—"} unverified={row.warUnverified} note={row.warNote} />
                  {openCite === `${row.ticker}:war` ? (
                    <WarForm
                      ticker={row.ticker}
                      rating={(row.war.valueText ?? "n/a") as WarRating}
                      sourceUrl={row.war.sourceUrl ?? ""}
                      unverified={row.warUnverified}
                      busy={busy}
                      onSave={(payload) => void post({ op: "updateWar", ticker: row.ticker, ...payload })}
                    />
                  ) : null}
                </td>
                ) : null}
                <td className="screener-muted max-w-xs p-2 text-xs">{row.why.join("; ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="screener-frame shrink-0 rounded-lg border p-4">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Compare</h2>
        {compared.length < 2 ? (
          <p className="screener-muted mt-2 text-sm">Select two or more tickers to put them side by side.</p>
        ) : (
          <div ref={compareFrameRef} className="screener-frame mt-3 max-h-[min(60vh,calc(100dvh-2.5rem))] overflow-auto">
            <table className="screener-table text-sm">
              <thead>
                <tr>
                  <th className="screener-pin screener-pin-field p-2 text-left">Field</th>
                  {compared.map((row) => (
                    <th key={row.ticker} className="screener-ticker p-2 text-left font-mono">{row.ticker}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <CompareRow label="Name" values={compared.map((row) => row.name ?? "—")} />
                <CompareRow label="Sector" values={compared.map((row) => row.sector.valueText ?? "—")} cites={compared.map((row) => row.sector)} />
                <CompareRow label="Industry" values={compared.map((row) => row.industry.valueText ?? "—")} cites={compared.map((row) => row.industry)} />
                <CompareRow label="What they do" values={compared.map((row) => row.blurb.valueText ?? "—")} cites={compared.map((row) => row.blurb)} />
                <CompareRow label="Market cap" values={compared.map((row) => formatMarketCap(row.marketCap.valueNum, typeof row.marketCap.meta?.marketCapText === "string" ? row.marketCap.meta.marketCapText : null))} cites={compared.map((row) => row.marketCap)} />
                <CompareRow label="Trailing P/E" values={compared.map((row) => formatRatio(row.peTrailing.valueNum))} cites={compared.map((row) => row.peTrailing)} />
                <CompareRow label="Forward P/E (consensus)" values={compared.map((row) => formatRatio(row.peForward.valueNum))} cites={compared.map((row) => row.peForward)} />
                <CompareRow label="PEG" values={compared.map((row) => formatRatio(row.peg.valueNum))} cites={compared.map((row) => row.peg)} />
                <CompareRow label="Trailing P/S" values={compared.map((row) => formatRatio(row.psTrailing.valueNum))} cites={compared.map((row) => row.psTrailing)} />
                <CompareRow label="Forward P/S (consensus)" values={compared.map((row) => formatRatio(row.psForward.valueNum))} cites={compared.map((row) => row.psForward)} />
                <CompareRow label="Revenue TTM" values={compared.map((row) => formatMarketCap(row.revenueTtm.valueNum))} cites={compared.map((row) => row.revenueTtm)} />
                <CompareRow label="EPS TTM" values={compared.map((row) => formatRatio(row.epsTtm.valueNum))} cites={compared.map((row) => row.epsTtm)} />
                <CompareRow label="Fwd EPS (FY+1E)" values={compared.map((row) => formatRatio(row.fwdEpsFy1.valueNum))} cites={compared.map((row) => row.fwdEpsFy1)} />
                <CompareRow label="Fwd P/E" values={compared.map((row) => formatRatio(row.fwdPe.valueNum))} cites={compared.map((row) => row.fwdPe)} />
                <CompareRow label="Fwd Rev (FY+1E)" values={compared.map((row) => formatMarketCap(row.fwdRevFy1.valueNum))} cites={compared.map((row) => row.fwdRevFy1)} />
                <CompareRow label="Fwd Rev Growth %" values={compared.map((row) => formatPctPoints(row.fwdRevGrowthPct.valueNum))} cites={compared.map((row) => row.fwdRevGrowthPct)} />
                <CompareRow label="Fwd EBITDA (FY+1E)" values={compared.map((row) => formatMarketCap(row.fwdEbitdaFy1.valueNum))} cites={compared.map((row) => row.fwdEbitdaFy1)} />
                <CompareRow label="Implied Fwd FCF (modeled)" values={compared.map((row) => formatMarketCap(row.impliedFwdFcf.valueNum))} cites={compared.map((row) => row.impliedFwdFcf)} />
                <CompareRow label="Implied Fwd FCF Yield % (modeled)" values={compared.map((row) => formatPctPoints(row.impliedFwdFcfYieldPct.valueNum))} cites={compared.map((row) => row.impliedFwdFcfYieldPct)} />
                <CompareRow label="Schwab P/E (basis unstated)" values={compared.map((row) => formatRatio(row.peSchwab.valueNum))} cites={compared.map((row) => row.peSchwab)} />
                <CompareRow label={`SPY ${filters.corrWindow}`} values={compared.map((row) => formatCorrelation(row.corrSpy[filters.corrWindow].valueNum))} cites={compared.map((row) => row.corrSpy[filters.corrWindow])} />
                <CompareRow label={`QQQ ${filters.corrWindow}`} values={compared.map((row) => formatCorrelation(row.corrQqq[filters.corrWindow].valueNum))} cites={compared.map((row) => row.corrQqq[filters.corrWindow])} />
                <CompareRow label={`Corr to Joint ${filters.corrWindow}`} values={compared.map((row) => formatCorrelation(row.corrJoint[filters.corrWindow].valueNum))} cites={compared.map((row) => row.corrJoint[filters.corrWindow])} />
                <CompareRow label="War exposure" values={compared.map((row) => `${row.war.valueText ?? "—"}${row.warUnverified ? " (unverified)" : ""}`)} cites={compared.map((row) => row.war)} />
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="text-xs text-zinc-300 print:text-black">
        Market-cap bands are screen definitions: mega ≥ $200B, large $10B–$200B, mid $2B–$10B, small $300M–$2B, micro below $300M.
        Size rank is the order of cited market caps.
        Implied FCF (modeled) is Consensus Rev × Trailing SEC FCF Margin, not Street FCF consensus.
      </p>
    </div>
    {rail}
    </div>
  );
}

function NumberField({ label: text, value, onChange }: { label: string; value: number | null; onChange: (value: number | null) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className={label}>{text}</span>
      <input
        className={`${control} w-28`}
        inputMode="decimal"
        value={value ?? ""}
        onChange={(event) => {
          const next = event.target.value.trim();
          onChange(next === "" || !Number.isFinite(Number(next)) ? null : Number(next));
        }}
      />
    </label>
  );
}

function SortHead({ label: text, active, onClick, split = false, pin, title }: { label: string; active: boolean; onClick: () => void; split?: boolean; pin?: "ticker"; title?: string }) {
  const pinClass = pin === "ticker" ? "screener-pin screener-pin-ticker" : "";
  return (
    <th className={`${pinClass} ${split ? "screener-split p-2" : "p-2"}`}>
      <button type="button" title={title} className={active ? "underline decoration-1 underline-offset-4" : undefined} onClick={onClick}>
        {text}
      </button>
    </th>
  );
}

function Cite({
  id,
  open,
  setOpen,
  cited,
  text,
  estimate,
  modeled,
  unverified,
  note,
}: {
  id: string;
  open: string | null;
  setOpen: (id: string | null) => void;
  cited: Cited;
  text: string;
  estimate?: boolean;
  modeled?: boolean;
  unverified?: boolean;
  note?: string | null;
}) {
  const lines = citationLines(cited);
  if (note) lines.push(note);
  const tip = lines.join("\n");
  return (
    <span className="relative inline-flex flex-col">
      <button
        type="button"
        className="text-left text-inherit"
        title={tip}
        aria-expanded={open === id}
        onClick={() => setOpen(open === id ? null : id)}
      >
        {text}
        {estimate && text !== "—" ? <span className="screener-muted ml-1 text-[10px] uppercase tracking-wide">cons.</span> : null}
        {modeled && text !== "—" ? <span className="ml-1 text-[10px] uppercase tracking-wide text-amber-200">modeled</span> : null}
        {cited.singleSource && text !== "—" ? <sup className="screener-muted ml-0.5">1</sup> : null}
        {cited.disagreement ? <sup className="screener-mark ml-0.5">≠</sup> : null}
        {unverified && text !== "—" ? <sup className="screener-muted ml-0.5">?</sup> : null}
      </button>
      <span className="screener-cite hidden text-[10px] leading-snug text-zinc-300">{sourceLabel(cited.source)}{cited.asOf ? ` · ${cited.asOf}` : ""}</span>
      {open === id ? (
        <span className="absolute left-0 top-full z-20 mt-1 w-72 rounded-md border border-zinc-400 bg-zinc-950 p-2 text-xs font-sans text-zinc-100 shadow-lg">
          {lines.map((line) => (
            <span key={line} className="block">{line}</span>
          ))}
        </span>
      ) : null}
    </span>
  );
}

function WarForm({
  ticker,
  rating,
  sourceUrl,
  unverified,
  busy,
  onSave,
}: {
  ticker: string;
  rating: WarRating;
  sourceUrl: string;
  unverified: boolean;
  busy: boolean;
  onSave: (payload: { rating: WarRating; sourceUrl: string; unverified: boolean }) => void;
}) {
  const [nextRating, setRating] = useState(rating);
  const [nextUrl, setUrl] = useState(sourceUrl);
  const [nextFlag, setFlag] = useState(unverified);
  return (
    <form
      className="screener-no-print mt-2 flex w-56 flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ rating: nextRating, sourceUrl: nextUrl, unverified: nextFlag });
      }}
    >
      <span className="text-[10px] uppercase tracking-wide text-zinc-300">Edit {ticker} war exposure</span>
      <select className={control} value={nextRating} onChange={(event) => setRating(event.target.value as WarRating)}>
        {WAR_RATINGS.map((item) => (
          <option key={item} value={item}>{item}</option>
        ))}
      </select>
      <input className={control} value={nextUrl} placeholder="https:// source" onChange={(event) => setUrl(event.target.value)} />
      <label className="flex items-center gap-1 text-xs text-zinc-100">
        <input type="checkbox" checked={nextFlag} onChange={(event) => setFlag(event.target.checked)} />
        Single-source / unverified
      </label>
      <button type="submit" className={button} disabled={busy}>Save rating</button>
    </form>
  );
}

function CompareRow({ label: text, values, cites }: { label: string; values: string[]; cites?: Cited[] }) {
  return (
    <tr>
      <th className="screener-pin screener-pin-field screener-muted p-2 text-left text-xs font-medium normal-case">{text}</th>
      {values.map((value, index) => (
        <td key={`${text}-${index}`} className="p-2" title={cites?.[index] ? citationLines(cites[index]!).join("\n") : undefined}>
          {value}
          {cites?.[index]?.asOf ? <span className="screener-muted mt-1 block text-[10px]">{sourceLabel(cites[index]!.source)} · {cites[index]!.asOf}</span> : null}
        </td>
      ))}
    </tr>
  );
}
