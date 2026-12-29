"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { CompanyFilingsPanel } from "@/app/components/company/CompanyFilingsPanel";
import { CompanyFinancialsCharts } from "@/app/components/company/CompanyFinancialsCharts";
import { CompanyNewsGrid } from "@/app/components/company/CompanyNewsGrid";
import { CompanyRangeChart } from "@/app/components/company/CompanyRangeChart";
import { CompanyRightRail } from "@/app/components/company/CompanyRightRail";
import { ValuationCheckBanner, ValuationVerifiedBadge } from "@/app/components/company/ValuationCheckBanner";
import { COMPANY_CARD, COMPANY_LABEL, COMPANY_TAB, COMPANY_TAB_ACTIVE } from "@/app/components/company/companyUi";
import { XSymbolDigestCard } from "@/app/components/company/XSymbolDigestCard";
import { usePrivacy } from "@/app/components/PrivacyProvider";
import type { Row } from "@/app/components/PositionsGroupedTable";
import { SymbolPositionsTable } from "@/app/components/SymbolPositionsTable";
import { SymbolNotesSection } from "@/app/terminal/symbol/[symbol]/SymbolNotesSection";
import {
  computeSymbolPageCostBasis,
  computeSymbolPageExposure,
  computeSymbolPageUnrealizedPnl,
} from "@/lib/analytics/symbolPageExposure";
import { formatSignedUsd2 } from "@/lib/format";
import type { ChartCandle } from "@/lib/charts/types";
import { employeeChange, netIncomePerEmployee, revenuePerEmployee } from "@/lib/companyOverview/perEmployee";
import {
  formatMaybeInt,
  formatMaybeNumber,
  formatMaybePct,
  formatMaybeUsdCompact,
} from "@/lib/companyOverview/format";
import type { PriceBar, RangeKey } from "@/lib/companyOverview/rangeReturns";
import {
  companyPageHref,
  normCompanySymbol,
  parseCompanyTab,
  writeLastCompanySymbol,
  type CompanyTab,
} from "@/lib/companyOverview/symbolRail";
import type { CompanyOverviewPayload } from "@/lib/companyOverview/types";
import { formatUsd2 } from "@/lib/format";
import { formatDisplayDate } from "@/lib/formatDate";
import { comparePageHref } from "@/lib/companyOverview/compareSymbols";
import { chartPageHref } from "@/lib/symbolPage";
import { posNegClass } from "@/lib/terminal/colors";

type QuoteLite = {
  symbol: string;
  last: number | null;
  close: number | null;
  change: number | null;
  changePercent: number | null;
  volume: number | null;
  week52High: number | null;
  week52Low: number | null;
  extendedPrice?: number | null;
};

const TABS: Array<{ id: CompanyTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "financials", label: "Financials" },
  { id: "filings", label: "Filings" },
  { id: "news", label: "News" },
  { id: "book", label: "Book & Notes" },
];

function candleDate(candle: ChartCandle): string | null {
  if (typeof candle.time === "string" && /^\d{4}-\d{2}-\d{2}/.test(candle.time)) return candle.time.slice(0, 10);
  if (typeof candle.time === "number" && Number.isFinite(candle.time)) {
    return new Date(candle.time * 1000).toISOString().slice(0, 10);
  }
  return null;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-zinc-800 py-1.5">
      <dt className={COMPANY_LABEL}>{label}</dt>
      <dd className="text-sm tabular-nums text-zinc-50">{value}</dd>
    </div>
  );
}

export function CompanyOverviewClient() {
  const params = useParams<{ symbol?: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const privacy = usePrivacy();
  const sym = normCompanySymbol(params?.symbol ?? "") ?? "";
  const tab = parseCompanyTab(search.get("tab"));

  const [overview, setOverview] = useState<CompanyOverviewPayload | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteLite | null>(null);
  const [chartMeta, setChartMeta] = useState<{
    name: string | null;
    exchange: string | null;
    previousClose: number | null;
    postMarket: { price: number } | null;
    preMarket: { price: number } | null;
  } | null>(null);
  const [bars, setBars] = useState<Array<PriceBar & { volume?: number | null }>>([]);
  const [range, setRange] = useState<RangeKey>("1Y");
  const [positions, setPositions] = useState<Row[]>([]);
  const [peerQuotes, setPeerQuotes] = useState<QuoteLite[]>([]);
  const [peerFunds, setPeerFunds] = useState<Record<string, { marketCap: number | null; pe: number | null }>>({});
  const [portfolioAbs, setPortfolioAbs] = useState<number | null>(null);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [story, setStory] = useState<string | null>(null);

  useEffect(() => {
    if (!sym) return;
    writeLastCompanySymbol(window.localStorage, sym);
  }, [sym]);

  useEffect(() => {
    if (!sym) return;
    let cancel = false;
    setOverviewError(null);
    void fetch(`/api/terminal/company-overview?symbol=${encodeURIComponent(sym)}`, { cache: "no-store" })
      .then((r) => r.json() as Promise<CompanyOverviewPayload & { ok?: boolean; error?: string }>)
      .then((json) => {
        if (cancel) return;
        if (!json.ok) throw new Error(json.error ?? "Overview unavailable");
        setOverview(json);
      })
      .catch((e) => {
        if (!cancel) {
          setOverview(null);
          setOverviewError(e instanceof Error ? e.message : String(e));
        }
      });
    return () => {
      cancel = true;
    };
  }, [sym]);

  useEffect(() => {
    if (!sym) return;
    let cancel = false;
    void fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols: [sym] }),
    })
      .then((r) => r.json() as Promise<{ ok?: boolean; quotes?: QuoteLite[] }>)
      .then((json) => {
        if (!cancel) setQuote(json.ok === false ? null : json.quotes?.[0] ?? null);
      })
      .catch(() => {
        if (!cancel) setQuote(null);
      });
    void fetch(`/api/charts/candles?symbol=${encodeURIComponent(sym)}&interval=1d`, { cache: "no-store" })
      .then((r) => r.json() as Promise<{ candles?: ChartCandle[]; meta?: {
        name?: string | null;
        exchange?: string | null;
        previousClose?: number | null;
        postMarket?: { price: number } | null;
        preMarket?: { price: number } | null;
      } }>)
      .then((json) => {
        if (cancel) return;
        const next: Array<PriceBar & { volume?: number | null }> = [];
        for (const candle of json.candles ?? []) {
          const date = candleDate(candle);
          if (!date || !(candle.close > 0)) continue;
          next.push({ date, close: candle.close, volume: candle.volume });
        }
        setBars(next);
        setChartMeta({
          name: json.meta?.name ?? null,
          exchange: json.meta?.exchange ?? null,
          previousClose: json.meta?.previousClose ?? null,
          postMarket: json.meta?.postMarket ?? null,
          preMarket: json.meta?.preMarket ?? null,
        });
      })
      .catch(() => {
        if (!cancel) setBars([]);
      });
    void fetch("/api/positions", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ positions?: Row[] }>)
      .then((json) => {
        if (cancel) return;
        const rows = (json.positions ?? []).filter((row) => {
          const s = (row.symbol ?? "").toUpperCase();
          const u = (row.underlyingSymbol ?? "").toUpperCase();
          const e = (row.effectiveUnderlyingSymbol ?? "").toUpperCase();
          return s === sym || u === sym || e === sym;
        });
        setPositions(rows);
      })
      .catch(() => {
        if (!cancel) setPositions([]);
      });
    return () => {
      cancel = true;
    };
  }, [sym]);

  useEffect(() => {
    const peers = overview?.peers ?? [];
    if (peers.length === 0) {
      setPeerQuotes([]);
      return;
    }
    let cancel = false;
    void fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols: peers }),
    })
      .then((r) => r.json() as Promise<{ quotes?: QuoteLite[] }>)
      .then((json) => {
        if (!cancel) setPeerQuotes(json.quotes ?? []);
      })
      .catch(() => {
        if (!cancel) setPeerQuotes([]);
      });
    void Promise.allSettled(
      peers.slice(0, 8).map(async (peer) => {
        const resp = await fetch(`/api/terminal/company?symbol=${encodeURIComponent(peer)}`, { cache: "no-store" });
        const json = (await resp.json()) as { ok?: boolean; marketCap?: number | null; pe?: number | null };
        return { peer, marketCap: json.ok ? json.marketCap ?? null : null, pe: json.ok ? json.pe ?? null : null };
      }),
    ).then((results) => {
      if (cancel) return;
      const next: Record<string, { marketCap: number | null; pe: number | null }> = {};
      for (const result of results) {
        if (result.status !== "fulfilled") continue;
        next[result.value.peer] = { marketCap: result.value.marketCap, pe: result.value.pe };
      }
      setPeerFunds(next);
    });
    return () => {
      cancel = true;
    };
  }, [overview?.peers]);

  useEffect(() => {
    let cancel = false;
    void fetch("/api/exposure", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ ok?: boolean; exposure?: Array<{ spotMarketValue: number; syntheticMarketValue: number }> }>)
      .then((json) => {
        if (cancel || !json.ok) return;
        const total = (json.exposure ?? []).reduce((sum, row) => {
          const spot = Number.isFinite(row.spotMarketValue) ? Math.abs(row.spotMarketValue) : 0;
          const synth = Number.isFinite(row.syntheticMarketValue) ? Math.abs(row.syntheticMarketValue) : 0;
          return sum + spot + synth;
        }, 0);
        setPortfolioAbs(total > 0 ? total : null);
      })
      .catch(() => {
        if (!cancel) setPortfolioAbs(null);
      });
    return () => {
      cancel = true;
    };
  }, [sym]);

  useEffect(() => {
    if ((tab !== "book" && tab !== "overview") || !sym) return;
    let cancel = false;
    void fetch(`/api/symbols/story?symbol=${encodeURIComponent(sym)}&mode=cache`, { cache: "no-store" })
      .then((r) => r.json() as Promise<{ ok?: boolean; businessSummary?: string }>)
      .then((json) => {
        if (!cancel) setStory(json.businessSummary ?? null);
      })
      .catch(() => {
        if (!cancel) setStory(null);
      });
    return () => {
      cancel = true;
    };
  }, [tab, sym]);

  const stats = overview?.stats;
  const profile = overview?.profile;
  const lastBar = bars.length > 0 ? bars[bars.length - 1]! : null;
  const prevBar = bars.length > 1 ? bars[bars.length - 2]! : null;
  const last = quote?.last ?? lastBar?.close ?? null;
  const prevClose = quote?.close ?? chartMeta?.previousClose ?? prevBar?.close ?? null;
  const chg = quote?.change ?? (last != null && prevClose != null ? last - prevClose : null);
  const chgPct =
    quote?.changePercent != null
      ? quote.changePercent * 100
      : last != null && prevClose != null && prevClose !== 0
        ? ((last - prevClose) / prevClose) * 100
        : null;
  const ext = quote?.extendedPrice ?? chartMeta?.postMarket?.price ?? chartMeta?.preMarket?.price ?? null;
  const displayQuote: QuoteLite | null =
    last != null || quote != null
      ? {
          symbol: sym,
          last,
          close: prevClose,
          change: chg,
          changePercent: chgPct != null ? chgPct / 100 : null,
          volume: quote?.volume ?? lastBar?.volume ?? null,
          week52High: quote?.week52High ?? stats?.week52High ?? null,
          week52Low: quote?.week52Low ?? stats?.week52Low ?? null,
          extendedPrice: ext,
        }
      : null;
  const exposure = useMemo(() => computeSymbolPageExposure(positions, displayQuote), [positions, displayQuote]);
  const costBasis = useMemo(() => computeSymbolPageCostBasis(positions, sym), [positions, sym]);
  const unrealized = useMemo(
    () => computeSymbolPageUnrealizedPnl(last, costBasis, exposure.heldShares),
    [costBasis, exposure.heldShares, last],
  );
  const name = profile?.companyName ?? chartMeta?.name ?? quote?.symbol ?? sym;
  const employees = profile?.employees ?? null;
  const revPerEmp = revenuePerEmployee(stats?.revenueTtm, employees);
  const niPerEmp = netIncomePerEmployee(stats?.netIncomeTtm, employees);
  const empChg = employeeChange(employees, profile?.employeesYearAgo);
  const description = (profile?.description ?? story ?? "").trim();
  const chartHref = chartPageHref(sym) ?? `/charts/${encodeURIComponent(sym)}`;

  function setTab(next: CompanyTab) {
    router.replace(companyPageHref(sym, next), { scroll: false });
  }

  if (!sym) {
    return <div className="p-6 text-sm text-zinc-300">Missing symbol.</div>;
  }

  return (
    <div className="flex w-full flex-col bg-[#0a0a0a] text-zinc-100 lg:min-h-0 lg:flex-1 lg:flex-row">
      <div className="min-w-0 flex-1 px-4 py-4 sm:px-6 lg:overflow-y-auto">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">{name}</h1>
              <span className="font-mono text-lg text-zinc-300">{sym}</span>
              {profile?.exchange || chartMeta?.exchange ? (
                <span className="rounded-full border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-200">
                  {profile?.exchange ?? chartMeta?.exchange}
                </span>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {profile?.sector ? (
                <span className="rounded-full border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-200">
                  {profile.sector}
                </span>
              ) : null}
              {profile?.industry ? (
                <span className="rounded-full border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-200">
                  {profile.industry}
                </span>
              ) : null}
            </div>
            <div className="mt-3 flex flex-wrap items-baseline gap-3">
              <div className="text-4xl font-semibold tabular-nums text-zinc-50">{formatMaybeNumber(last, 2)}</div>
              <div className={"text-lg font-semibold tabular-nums " + posNegClass(chg)}>
                {chg == null ? "—" : `${chg > 0 ? "+" : ""}${chg.toFixed(2)}`} {formatMaybePct(chgPct, 2, true)}
              </div>
            </div>
            {ext != null ? (
              <div className="mt-1 text-sm text-zinc-300">
                Extended hours {formatMaybeNumber(ext, 2)}
                {prevClose != null ? (
                  <span className={"ml-2 " + posNegClass(ext - prevClose)}>
                    {(ext - prevClose > 0 ? "+" : "") + (ext - prevClose).toFixed(2)}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={comparePageHref([sym])}
              className="rounded-lg border border-zinc-400 bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-50 hover:bg-zinc-800"
            >
              Compare
            </Link>
            <Link
              href={chartHref}
              className="rounded-lg border border-zinc-300 bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-white"
            >
              Full chart →
            </Link>
          </div>
        </div>

        {overviewError ? <p className="mt-3 text-sm text-amber-200">{overviewError}</p> : null}

        <div className="mt-4 flex flex-wrap gap-1 border-b border-zinc-600 pb-2">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={tab === item.id ? COMPANY_TAB_ACTIVE : COMPANY_TAB}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-4">
          <CompanyRangeChart bars={bars} range={range} onRangeChange={setRange} symbol={sym} />
        </div>

        {tab === "overview" ? (
          <div className="mt-4 grid gap-4">
            <ValuationCheckBanner check={overview?.valuationCheck} symbol={sym} />
            <div className="grid gap-4 lg:grid-cols-2">
              <div className={COMPANY_CARD}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-zinc-50">Key Stats</div>
                  <ValuationVerifiedBadge check={overview?.valuationCheck} />
                </div>
                <dl className="mt-2">
                  <Stat label="Market Cap" value={formatMaybeUsdCompact(stats?.marketCap)} />
                  <Stat label="Enterprise Value" value={formatMaybeUsdCompact(stats?.enterpriseValue)} />
                  <Stat
                    label="P/E (TTM / Forward)"
                    value={`${formatMaybeNumber(stats?.peTtm, 1)} / ${formatMaybeNumber(stats?.peForward, 1)}`}
                  />
                  <Stat label="P/S" value={formatMaybeNumber(stats?.ps, 2)} />
                  <Stat label="P/B" value={formatMaybeNumber(stats?.pb, 2)} />
                  <Stat label="EPS (TTM)" value={formatMaybeNumber(stats?.epsTtm, 2)} />
                  <Stat label="Revenue (TTM)" value={formatMaybeUsdCompact(stats?.revenueTtm)} />
                  <Stat label="Net Margin" value={formatMaybePct(stats?.netMargin, 1)} />
                  <Stat label="ROE" value={formatMaybePct(stats?.roe, 1)} />
                  <Stat label="Debt/Equity" value={formatMaybeNumber(stats?.debtEquity, 2)} />
                  <Stat label="Free Cash Flow" value={formatMaybeUsdCompact(stats?.freeCashFlow)} />
                  <Stat
                    label="52W High / Low"
                    value={`${formatMaybeNumber(stats?.week52High ?? quote?.week52High, 2)} / ${formatMaybeNumber(stats?.week52Low ?? quote?.week52Low, 2)}`}
                  />
                  <Stat label="Avg Volume" value={formatMaybeInt(stats?.avgVol)} />
                  <Stat label="Shares Outstanding" value={formatMaybeInt(stats?.sharesOutstanding)} />
                </dl>
              </div>
              <div className={COMPANY_CARD}>
                <div className="text-sm font-semibold text-zinc-50">Upcoming Earnings</div>
                <dl className="mt-2">
                  <Stat label="Next date" value={overview?.earnings.nextDate ? formatDisplayDate(overview.earnings.nextDate) : "—"} />
                  <Stat
                    label="EPS estimate"
                    value={
                      overview?.earnings.epsEstimate == null
                        ? "—"
                        : `${formatMaybeNumber(overview.earnings.epsEstimate, 2)}${
                            overview.earnings.epsEstimateSource === "yahoo_0q"
                              ? " · Yahoo 0q"
                              : overview.earnings.epsEstimateSource === "fmp_annual"
                                ? " · FMP FY+1E"
                                : ""
                          }`
                    }
                  />
                  <Stat
                    label="Revenue estimate"
                    value={
                      overview?.earnings.revenueEstimate == null
                        ? "—"
                        : `${formatMaybeUsdCompact(overview.earnings.revenueEstimate)}${
                            overview.earnings.revenueEstimateSource === "yahoo_0q"
                              ? " · Yahoo 0q"
                              : overview.earnings.revenueEstimateSource === "fmp_annual"
                                ? " · FMP FY+1E"
                                : ""
                          }`
                    }
                  />
                </dl>
                <div className="mt-3 text-xs font-medium text-zinc-300">Recent quarters</div>
                {overview?.earnings.history?.length ? (
                  <ul className="mt-2 space-y-1">
                    {overview.earnings.history.map((print, i) => (
                      <li key={`${print.period ?? i}`} className="flex items-center justify-between text-sm">
                        <span className="text-zinc-300">{print.period ?? print.date ?? "—"}</span>
                        <span className="tabular-nums text-zinc-100">
                          {formatMaybeNumber(print.actual, 2)} vs {formatMaybeNumber(print.estimate, 2)}
                        </span>
                        <span
                          className={
                            "rounded px-1.5 py-0.5 text-[11px] font-semibold " +
                            (print.result === "beat"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : print.result === "miss"
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-zinc-700 text-zinc-200")
                          }
                        >
                          {print.result ?? "—"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-zinc-300">No recent EPS prints available.</p>
                )}
              </div>
            </div>

            <CompanyFinancialsCharts symbol={sym} compact />

            <div className="grid gap-4 lg:grid-cols-2">
              <div className={COMPANY_CARD}>
                <div className="text-sm font-semibold text-zinc-50">Employees</div>
                <dl className="mt-2">
                  <Stat label="Headcount" value={formatMaybeInt(employees)} />
                  <Stat
                    label="1Y change"
                    value={
                      empChg
                        ? `${empChg.delta > 0 ? "+" : ""}${formatMaybeInt(empChg.delta)} (${formatMaybePct(empChg.pct, 1, true)})`
                        : "—"
                    }
                  />
                  <Stat label="Revenue / employee" value={formatMaybeUsdCompact(revPerEmp)} />
                  <Stat label="Net income / employee" value={formatMaybeUsdCompact(niPerEmp)} />
                </dl>
              </div>
              <div className={COMPANY_CARD}>
                <div className="text-sm font-semibold text-zinc-50">Company Info</div>
                <dl className="mt-2">
                  <Stat label="Sector" value={profile?.sector ?? "—"} />
                  <Stat label="Industry" value={profile?.industry ?? "—"} />
                  <Stat label="CEO" value={profile?.ceo ?? "—"} />
                  <Stat label="HQ" value={profile?.hq ?? "—"} />
                  <Stat label="Founded" value={profile?.founded ?? "—"} />
                  <Stat label="IPO Date" value={profile?.ipoDate ? formatDisplayDate(profile.ipoDate) : "—"} />
                  <Stat label="CIK" value={profile?.cik ?? "—"} />
                  <Stat label="ISIN" value={profile?.isin ?? "—"} />
                </dl>
                {profile?.website ? (
                  <p className="mt-2 text-sm">
                    <a href={profile.website} target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">
                      {profile.website}
                    </a>
                  </p>
                ) : (
                  <p className="mt-2 text-sm text-zinc-300">Website —</p>
                )}
                {description ? (
                  <div className="mt-3">
                    <p className={"text-sm leading-6 text-zinc-200 " + (aboutOpen ? "" : "line-clamp-4")}>{description}</p>
                    <button
                      type="button"
                      onClick={() => setAboutOpen((v) => !v)}
                      className="mt-2 text-xs font-semibold text-cyan-300"
                    >
                      {aboutOpen ? "Show less" : "Show more"}
                    </button>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-zinc-300">Business description unavailable.</p>
                )}
              </div>
            </div>

            <div className={COMPANY_CARD}>
              <div className="text-sm font-semibold text-zinc-50">Peers</div>
              {overview?.peers?.length ? (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[28rem] text-left text-sm">
                    <thead className="text-xs text-zinc-300">
                      <tr>
                        <th className="py-1 font-medium">Ticker</th>
                        <th className="py-1 font-medium">Price</th>
                        <th className="py-1 font-medium">1D %</th>
                        <th className="py-1 font-medium">Market cap</th>
                        <th className="py-1 font-medium">P/E</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.peers.map((peer) => {
                        const q = peerQuotes.find((row) => row.symbol.toUpperCase() === peer);
                        const pct = q?.changePercent != null ? q.changePercent * 100 : null;
                        return (
                          <tr key={peer} className="border-t border-zinc-800">
                            <td className="py-1.5">
                              <Link href={companyPageHref(peer)} className="font-mono text-cyan-300 hover:underline">
                                {peer}
                              </Link>
                            </td>
                            <td className="py-1.5 tabular-nums">{formatMaybeNumber(q?.last, 2)}</td>
                            <td className={"py-1.5 tabular-nums " + posNegClass(pct)}>{formatMaybePct(pct, 2, true)}</td>
                            <td className="py-1.5 tabular-nums">{formatMaybeUsdCompact(peerFunds[peer]?.marketCap)}</td>
                            <td className="py-1.5 tabular-nums">{formatMaybeNumber(peerFunds[peer]?.pe, 1)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-2 text-sm text-zinc-300">No peer list available for this symbol.</p>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className={COMPANY_CARD}>
                <div className="text-sm font-semibold text-zinc-50">Book Position & Exposure</div>
                <dl className="mt-2">
                  <Stat label="Shares" value={formatMaybeNumber(exposure.heldShares, 2)} />
                  <Stat
                    label="Avg cost"
                    value={
                      costBasis.avgCost == null
                        ? "—"
                        : formatUsd2(costBasis.avgCost, { mask: privacy.masked })
                    }
                  />
                  <Stat
                    label="Market value"
                    value={formatUsd2(exposure.spotMv, { mask: privacy.masked })}
                  />
                  <Stat
                    label="Unrealized P&L"
                    value={
                      unrealized.dollars == null
                        ? "—"
                        : `${formatSignedUsd2(unrealized.dollars, { mask: privacy.masked })}${
                            unrealized.pct == null
                              ? ""
                              : ` (${unrealized.pct > 0 ? "+" : ""}${unrealized.pct.toFixed(2)}%)`
                          }`
                    }
                  />
                  <Stat
                    label="Portfolio weight"
                    value={
                      portfolioAbs != null && portfolioAbs > 0
                        ? formatMaybePct(Math.abs(exposure.netMv) / portfolioAbs, 1)
                        : "—"
                    }
                  />
                  <Stat label="Net shares (Δ-adj)" value={formatMaybeNumber(exposure.netShares, 2)} />
                  <Stat label="Options rows" value={String(positions.filter((p) => p.securityType === "option").length)} />
                </dl>
              </div>
              <SymbolNotesSection symbol={sym} />
            </div>
            <XSymbolDigestCard symbol={sym} />
            <CompanyNewsGrid symbol={sym} companyName={profile?.companyName ?? null} maxItems={8} />
          </div>
        ) : null}

        {tab === "financials" ? (
          <div className="mt-4 grid gap-4">
            <CompanyFinancialsCharts symbol={sym} />
            <div className={COMPANY_CARD}>
              <div className="text-sm font-semibold text-zinc-50">Trailing figures</div>
              <p className="mt-1 text-sm text-zinc-300">TTM figures from SEC companyfacts, Schwab, and Yahoo.</p>
              <dl className="mt-3 grid gap-x-8 md:grid-cols-2">
                <Stat label="Revenue (TTM)" value={formatMaybeUsdCompact(stats?.revenueTtm)} />
                <Stat label="EPS (TTM)" value={formatMaybeNumber(stats?.epsTtm, 2)} />
                <Stat label="Net income (TTM)" value={formatMaybeUsdCompact(stats?.netIncomeTtm)} />
                <Stat label="Free cash flow" value={formatMaybeUsdCompact(stats?.freeCashFlow)} />
                <Stat label="Net margin" value={formatMaybePct(stats?.netMargin, 1)} />
                <Stat label="ROE" value={formatMaybePct(stats?.roe, 1)} />
                <Stat label="P/E TTM" value={formatMaybeNumber(stats?.peTtm, 1)} />
                <Stat label="P/S" value={formatMaybeNumber(stats?.ps, 2)} />
                <Stat label="P/B" value={formatMaybeNumber(stats?.pb, 2)} />
                <Stat label="Debt/Equity" value={formatMaybeNumber(stats?.debtEquity, 2)} />
              </dl>
            </div>
          </div>
        ) : null}

        {tab === "filings" ? (
          <div className="mt-4">
            <CompanyFilingsPanel filings={overview?.filings ?? []} />
          </div>
        ) : null}

        {tab === "news" ? (
          <div className="mt-4 grid gap-4">
            <XSymbolDigestCard symbol={sym} />
            <CompanyNewsGrid symbol={sym} companyName={profile?.companyName ?? null} maxItems={24} />
          </div>
        ) : null}

        {tab === "book" ? (
          <div className="mt-4 grid gap-4">
            <div className={COMPANY_CARD}>
              <div className="text-sm font-semibold text-zinc-50">Book position & options exposure</div>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <div>
                  <div className={COMPANY_LABEL}>Held / synthetic / net shares</div>
                  <div className="mt-1 tabular-nums text-zinc-50">
                    {formatMaybeNumber(exposure.heldShares, 2)} / {formatMaybeNumber(exposure.synthShares, 2)} /{" "}
                    {formatMaybeNumber(exposure.netShares, 2)}
                  </div>
                </div>
                <div>
                  <div className={COMPANY_LABEL}>Spot / synthetic / net MV</div>
                  <div className="mt-1 tabular-nums text-zinc-50">
                    {formatUsd2(exposure.spotMv, { mask: privacy.masked })} /{" "}
                    {formatUsd2(exposure.synthMv, { mask: privacy.masked })} /{" "}
                    {formatUsd2(exposure.netMv, { mask: privacy.masked })}
                  </div>
                </div>
                <div>
                  <div className={COMPANY_LABEL}>Rows</div>
                  <div className="mt-1 text-zinc-50">{positions.length}</div>
                </div>
              </div>
              <div className="mt-4">
                {positions.length === 0 ? (
                  <p className="text-sm text-zinc-300">No positions found for this symbol.</p>
                ) : (
                  <SymbolPositionsTable rows={positions} quote={displayQuote} privacyMasked={privacy.masked} />
                )}
              </div>
            </div>
            <SymbolNotesSection symbol={sym} />
            <div className={COMPANY_CARD}>
              <div className="text-sm font-semibold text-zinc-50">Company story</div>
              <p className="mt-2 text-sm leading-6 text-zinc-200">{story?.trim() || "No cached story yet."}</p>
            </div>
          </div>
        ) : null}
      </div>
      <CompanyRightRail
        symbol={sym}
        tab={tab}
        overview={overview}
        quote={displayQuote}
        bars={bars}
        collapsed={railCollapsed}
        onToggle={() => setRailCollapsed((v) => !v)}
      />
    </div>
  );
}
