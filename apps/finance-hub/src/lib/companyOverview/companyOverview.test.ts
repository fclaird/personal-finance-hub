import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { earningsBeatMiss, parseFinnhubEarningsHistory, parseLocalEarningsRaw } from "@/lib/companyOverview/earningsBeat";
import { listRecentFilings } from "@/lib/companyOverview/filingsList";
import {
  COMPANY_DASH,
  dashIfEmpty,
  formatMaybeNumber,
  formatMaybePct,
  formatMaybeUsdCompact,
  formatRangeReturn,
} from "@/lib/companyOverview/format";
import { mergeCompanyStats, schwabSliceFromProfile } from "@/lib/companyOverview/mergeFundamentals";
import { employeeChange, netIncomePerEmployee, revenuePerEmployee } from "@/lib/companyOverview/perEmployee";
import {
  allRangeReturns,
  averageVolume30d,
  rangeReturnPct,
  sliceBarsForRange,
  type PriceBar,
} from "@/lib/companyOverview/rangeReturns";
import { employeeHeadcountFromCompanyFacts, secTtmFromCompanyFacts } from "@/lib/companyOverview/secFacts";
import {
  companyPageHref,
  filterRailRows,
  jumpSymbolFromQuery,
  parseCompanyTab,
  readLastCompanySymbol,
  resolveCompanyNavHref,
  resolveCompanySymbol,
  topBookHoldingFromExposure,
  writeLastCompanySymbol,
} from "@/lib/companyOverview/symbolRail";
import { parseYahooCompanyOverview } from "@/lib/companyOverview/yahooParse";

function barsFrom(closes: Array<[string, number]>): PriceBar[] {
  return closes.map(([date, close]) => ({ date, close }));
}

describe("range returns", () => {
  const series = barsFrom([
    ["2024-12-31", 100],
    ["2025-01-02", 102],
    ["2025-06-02", 110],
    ["2025-11-03", 120],
    ["2025-12-01", 125],
    ["2025-12-15", 130],
    ["2025-12-16", 128],
    ["2025-12-17", 132],
    ["2025-12-18", 131],
    ["2025-12-19", 140],
  ]);

  it("computes 1D from the last two sessions", () => {
    const pct = rangeReturnPct(series, "1D", "2025-12-19");
    assert.ok(pct != null);
    assert.equal(Number(pct.toFixed(4)), Number((((140 / 131) - 1) * 100).toFixed(4)));
  });

  it("computes 5D from six sessions", () => {
    const slice = sliceBarsForRange(series, "5D", "2025-12-19");
    assert.equal(slice.length, 6);
    assert.equal(slice[0]!.date, "2025-12-01");
    const pct = rangeReturnPct(series, "5D", "2025-12-19");
    assert.ok(pct != null);
    assert.equal(Number(pct.toFixed(4)), Number((((140 / 125) - 1) * 100).toFixed(4)));
  });

  it("uses the prior year-end close for YTD", () => {
    const pct = rangeReturnPct(series, "YTD", "2025-12-19");
    assert.ok(pct != null);
    assert.equal(Number(pct.toFixed(4)), Number((((140 / 100) - 1) * 100).toFixed(4)));
  });

  it("returns null when a range has fewer than two prints", () => {
    assert.equal(rangeReturnPct([{ date: "2025-12-19", close: 10 }], "1Y"), null);
    assert.equal(rangeReturnPct([], "All"), null);
  });

  it("fills every range key", () => {
    const all = allRangeReturns(series, "2025-12-19");
    assert.equal(all.All != null, true);
    assert.equal(all["1D"] != null, true);
  });

  it("averages the prior 30 volumes and ignores a missing print", () => {
    const vols = Array.from({ length: 31 }, (_, i) => (i === 30 ? 300 : 100));
    assert.equal(averageVolume30d(vols), 100);
    assert.equal(averageVolume30d([]), null);
  });
});

describe("per-employee figures", () => {
  it("divides only when both inputs are present and > 0", () => {
    assert.equal(revenuePerEmployee(1_000_000, 100), 10_000);
    assert.equal(netIncomePerEmployee(50_000, 100), 500);
    assert.equal(revenuePerEmployee(1_000_000, 0), null);
    assert.equal(revenuePerEmployee(null, 100), null);
    assert.equal(netIncomePerEmployee(-10, 100), null);
    assert.equal(netIncomePerEmployee(10, -5), null);
  });

  it("computes headcount change only with two positive counts", () => {
    assert.deepEqual(employeeChange(110, 100), { delta: 10, pct: 10 });
    assert.equal(employeeChange(110, null), null);
    assert.equal(employeeChange(0, 100), null);
  });
});

describe("formatting fallbacks", () => {
  it("renders an em dash for missing values and never invents a number", () => {
    assert.equal(dashIfEmpty(null), COMPANY_DASH);
    assert.equal(dashIfEmpty("  "), COMPANY_DASH);
    assert.equal(formatMaybeNumber(null, 2), COMPANY_DASH);
    assert.equal(formatMaybePct(undefined), COMPANY_DASH);
    assert.equal(formatMaybeUsdCompact(null), COMPANY_DASH);
    assert.equal(formatRangeReturn(null), COMPANY_DASH);
    assert.equal(formatMaybeUsdCompact(1.25e9), "$1.25B");
    assert.equal(formatRangeReturn(1.5), "+1.50%");
    assert.equal(formatRangeReturn(-2), "-2.00%");
  });
});

describe("symbol rail helpers", () => {
  it("resolves last viewed, then top holding, then PLTR", () => {
    assert.equal(resolveCompanySymbol({ lastViewed: "nvda", topBookHolding: "AAPL" }), "NVDA");
    assert.equal(resolveCompanySymbol({ lastViewed: "", topBookHolding: "aapl" }), "AAPL");
    assert.equal(resolveCompanySymbol({}), "PLTR");
    assert.equal(resolveCompanyNavHref({ lastViewed: "msft" }), "/terminal/symbol/MSFT");
  });

  it("round-trips the last viewed symbol in storage", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    writeLastCompanySymbol(storage, "pltr");
    assert.equal(readLastCompanySymbol(storage), "PLTR");
    writeLastCompanySymbol(storage, "???");
    assert.equal(readLastCompanySymbol(storage), "PLTR");
  });

  it("filters rail rows and jumps to an exact or typed ticker", () => {
    const rows = [{ symbol: "PLTR" }, { symbol: "AAPL" }, { symbol: "AMZN" }];
    assert.deepEqual(
      filterRailRows(rows, "a").map((r) => r.symbol),
      ["AAPL", "AMZN"],
    );
    assert.equal(jumpSymbolFromQuery(rows, "aapl"), "AAPL");
    assert.equal(jumpSymbolFromQuery(rows, "ZZZZ"), "ZZZZ");
    assert.equal(companyPageHref("pltr", "news"), "/terminal/symbol/PLTR?tab=news");
    assert.equal(parseCompanyTab("filings"), "filings");
    assert.equal(parseCompanyTab("nope"), "overview");
  });

  it("picks the largest absolute exposure as the top book holding", () => {
    assert.equal(
      topBookHoldingFromExposure([
        { underlyingSymbol: "AAPL", spotMarketValue: 10, syntheticMarketValue: 0 },
        { underlyingSymbol: "NVDA", spotMarketValue: -80, syntheticMarketValue: 5 },
      ]),
      "NVDA",
    );
    assert.equal(topBookHoldingFromExposure([]), null);
  });
});

describe("earnings beat/miss and filings", () => {
  it("labels beat, miss, and inline only when both sides exist", () => {
    assert.equal(earningsBeatMiss(1.2, 1.0), "beat");
    assert.equal(earningsBeatMiss(0.8, 1.0), "miss");
    assert.equal(earningsBeatMiss(1, 1), "inline");
    assert.equal(earningsBeatMiss(1, null), null);
  });

  it("parses Finnhub history and local raw JSON without fabricating prints", () => {
    const rows = parseFinnhubEarningsHistory(
      [
        { actual: 1.1, estimate: 1.0, period: "2025-09-30", quarter: 3, year: 2025, surprisePercent: 10 },
        { actual: 0.9, estimate: 1.0, period: "2025-06-30", quarter: 2, year: 2025 },
      ],
      4,
    );
    assert.equal(rows.length, 2);
    assert.equal(rows[0]!.result, "beat");
    const local = parseLocalEarningsRaw(JSON.stringify({ epsEstimated: 0.4, revenueEstimated: 1e9 }));
    assert.equal(local.epsEstimate, 0.4);
    assert.equal(parseLocalEarningsRaw("not-json").epsEstimate, null);
  });

  it("lists recent SEC filings with EDGAR document URLs", () => {
    const filings = listRecentFilings(
      {
        form: ["8-K", "10-Q"],
        filingDate: ["2025-12-01", "2025-11-01"],
        accessionNumber: ["0001-23-000001", "0001-23-000002"],
        primaryDocument: ["a.htm", "b.htm"],
      },
      1321655,
      10,
    );
    assert.equal(filings.length, 2);
    assert.equal(filings[0]!.form, "8-K");
    assert.equal(filings[1]!.form, "10-Q");
    assert.match(filings[0]!.documentUrl, /sec\.gov\/Archives\/edgar\/data\/1321655\//);
  });
});

describe("yahoo parse and merge", () => {
  it("reads cited Yahoo fields and leaves missing ones null", () => {
    const parsed = parseYahooCompanyOverview({
      quoteSummary: {
        result: [
          {
            price: { longName: "Palantir", regularMarketPrice: { raw: 20 }, marketCap: { raw: 1e9 }, exchangeName: "NYSE" },
            defaultKeyStatistics: { trailingEps: { raw: 2 }, forwardPE: { raw: 15 }, sharesOutstanding: { raw: 100 } },
            assetProfile: {
              sector: "Technology",
              industry: "Software",
              fullTimeEmployees: { raw: 50 },
              city: "Denver",
              country: "United States",
              website: "https://www.palantir.com",
              companyOfficers: [{ name: "Alex Karp", title: "Chief Executive Officer" }],
              longBusinessSummary: "Builds software.",
            },
            financialData: { totalRevenue: { raw: 500 }, profitMargins: { raw: 0.2 } },
            summaryDetail: { trailingPE: { raw: 10 }, fiftyTwoWeekHigh: { raw: 25 }, fiftyTwoWeekLow: { raw: 10 } },
          },
        ],
      },
    });
    assert.ok(parsed);
    assert.equal(parsed!.ceo, "Alex Karp");
    assert.equal(parsed!.employees, 50);
    assert.equal(parsed!.peTtm, 10);
    assert.equal(parseYahooCompanyOverview({}), null);
  });

  it("prefers SEC trailing figures and does not invent missing stats", () => {
    const stats = mergeCompanyStats(
      schwabSliceFromProfile({
        companyName: "X",
        sector: "Tech",
        industry: null,
        marketCap: 10,
        pe: 12,
        divYield: null,
        beta: 1.1,
        week52High: 20,
        week52Low: 5,
        avgVol: 1000,
        raw: { sharesOutstanding: 9 },
      }),
      null,
      {
        revenueTtm: 100,
        epsTtm: 2,
        netIncomeTtm: 20,
        freeCashFlow: 15,
        employees: 10,
        employeesYearAgo: 8,
        cik: 1,
      },
    );
    assert.equal(stats.revenueTtm, 100);
    assert.equal(stats.epsTtm, 2);
    assert.equal(stats.peForward, null);
    assert.equal(stats.enterpriseValue, null);
    assert.equal(stats.marketCap, 10);
  });
});

describe("SEC employee facts", () => {
  it("reads the latest headcount and a print near one year earlier", () => {
    const payload = {
      facts: {
        dei: {
          EntityNumberOfEmployees: {
            units: {
              Employee: [
                { val: 100, end: "2023-12-31", form: "10-K" },
                { val: 120, end: "2024-12-31", form: "10-K" },
              ],
            },
          },
        },
      },
    };
    const heads = employeeHeadcountFromCompanyFacts(payload);
    assert.equal(heads.employees, 120);
    assert.equal(heads.employeesYearAgo, 100);
    const empty = secTtmFromCompanyFacts({});
    assert.equal(empty.revenueTtm, null);
    assert.equal(empty.employees, null);
  });
});
