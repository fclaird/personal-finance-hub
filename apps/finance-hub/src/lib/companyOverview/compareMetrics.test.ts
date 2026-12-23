import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bestInGroupIndexes,
  buildCompareGrid,
  buildCompareValues,
  pctFrom52wHigh,
} from "@/lib/companyOverview/compareMetrics";
import type { CompanyOverviewPayload } from "@/lib/companyOverview/types";

function overview(partial: Partial<CompanyOverviewPayload["stats"]> & { symbol?: string }): CompanyOverviewPayload {
  return {
    ok: true,
    symbol: partial.symbol ?? "AAA",
    profile: {
      companyName: "Test",
      exchange: null,
      sector: null,
      industry: null,
      ceo: null,
      hq: null,
      founded: null,
      ipoDate: null,
      website: null,
      cik: null,
      isin: null,
      description: null,
      employees: null,
      employeesYearAgo: null,
    },
    stats: {
      marketCap: partial.marketCap ?? null,
      enterpriseValue: partial.enterpriseValue ?? null,
      peTtm: partial.peTtm ?? null,
      peForward: partial.peForward ?? null,
      ps: partial.ps ?? null,
      pb: null,
      epsTtm: null,
      revenueTtm: partial.revenueTtm ?? null,
      netMargin: partial.netMargin ?? null,
      roe: partial.roe ?? null,
      debtEquity: null,
      freeCashFlow: partial.freeCashFlow ?? null,
      week52High: partial.week52High ?? null,
      week52Low: partial.week52Low ?? null,
      avgVol: null,
      sharesOutstanding: null,
      beta: null,
      divYield: null,
      netIncomeTtm: null,
      ebitda: partial.ebitda ?? null,
      totalCash: partial.totalCash ?? null,
      totalDebt: partial.totalDebt ?? null,
      revenueGrowth: partial.revenueGrowth ?? null,
      grossMargin: partial.grossMargin ?? null,
      operatingMargin: partial.operatingMargin ?? null,
    },
    earnings: {
      nextDate: null,
      nextTime: null,
      epsEstimate: null,
      revenueEstimate: null,
      epsEstimateSource: null,
      revenueEstimateSource: null,
      history: [],
    },
    filings: [],
    peers: [],
    sources: { schwab: false, yahoo: false, sec: false, finnhub: false, localEarnings: false, fmp: false },
    valuationCheck: {
      hasWarning: false,
      verified: false,
      headline: null,
      explanation: null,
      flags: [],
      sourcesChecked: [],
      sourcesMatched: [],
      sourcesDiverged: [],
      marketCap: {
        leftSource: "yahoo",
        rightSource: "fmp",
        leftValue: null,
        rightValue: null,
        divergencePct: null,
        thresholdPct: 0.1,
        flagged: false,
        comparable: false,
      },
      enterpriseValue: {
        leftSource: "yahoo",
        rightSource: "fmp",
        leftValue: null,
        rightValue: null,
        divergencePct: null,
        thresholdPct: 0.1,
        flagged: false,
        comparable: false,
      },
      sharesOutstanding: {
        leftSource: "yahoo",
        rightSource: "fmp",
        leftValue: null,
        rightValue: null,
        divergencePct: null,
        thresholdPct: 0.1,
        flagged: false,
        comparable: false,
      },
      capitalStructure: {
        impliedEvMinusMarketCap: null,
        netDebt: null,
        netDebtSource: null,
        gap: null,
        gapPctOfMax: null,
        dollarThreshold: 50_000_000,
        pctThreshold: 0.15,
        flagged: false,
        comparable: false,
      },
      liveEnterpriseValue: {
        yahooEv: null,
        fmpSecLiveEv: null,
        yahooSecLiveEv: null,
        fmpAnnualEv: null,
        netDebtUsed: null,
        netDebtSource: null,
        noncontrollingInterest: null,
        pair: {
          leftSource: "yahoo",
          rightSource: "fmp",
          leftValue: null,
          rightValue: null,
          divergencePct: null,
          thresholdPct: 0.1,
          flagged: false,
          comparable: false,
        },
      },
      recommendation: {
        recommendedMarketCap: null,
        recommendedEnterpriseValue: null,
        marketCapBasis: "Unavailable",
        enterpriseValueBasis: "Unavailable",
        confidence: "low",
        solutionHeadline: "No 2 sources match — verify latest 10-Q/10-K share count before relying on Market Cap multiples",
        guidance: "Open the Filings tab and confirm the latest 10-Q/10-K share count before using Market Cap multiples.",
        matchingSources: [],
        outlierSource: null,
      },
      fetchedAt: null,
      cache: false,
      stale: false,
    },
  };
}

describe("compare metrics", () => {
  it("ranks higher-is-better and lower-is-better and skips blanks", () => {
    assert.deepEqual(bestInGroupIndexes([1, 3, null, 3], "higher"), [1, 3]);
    assert.deepEqual(bestInGroupIndexes([10, 4, 7], "lower"), [1]);
    assert.deepEqual(bestInGroupIndexes([1, 2], "none"), []);
    assert.deepEqual(bestInGroupIndexes([null, null], "higher"), []);
    assert.deepEqual(bestInGroupIndexes([5], "higher"), []);
  });

  it("formats missing figures as an em dash and never invents EV/EBITDA", () => {
    assert.ok(Math.abs((pctFrom52wHigh(90, 100) ?? NaN) + 10) < 1e-9);
    assert.equal(pctFrom52wHigh(90, null), null);
    const values = buildCompareValues({
      symbol: "AAA",
      overview: overview({ peTtm: 20, enterpriseValue: 100, ebitda: null, marketCap: 80, freeCashFlow: 8 }),
      financials: null,
      quote: { last: 10, changePercent: 0.012, week52High: 12, week52Low: 6 },
      bars: [],
    });
    assert.equal(values.evEbitda.display, "—");
    assert.equal(values.evEbitda.value, null);
    assert.equal(values.pFcf.value, 10);
    assert.equal(values.dayPct.display, "+1.20%");
    assert.equal(values.impliedFcf.display, "—");
  });

  it("highlights the best P/E and 1Y return across columns", () => {
    const grid = buildCompareGrid([
      {
        symbol: "AAA",
        overview: overview({ peTtm: 30, symbol: "AAA" }),
        financials: null,
        quote: { last: 10, changePercent: 0, week52High: 12, week52Low: 8 },
        bars: [
          { date: "2024-12-19", close: 10 },
          { date: "2025-12-19", close: 12 },
        ],
      },
      {
        symbol: "BBB",
        overview: overview({ peTtm: 12, symbol: "BBB" }),
        financials: null,
        quote: { last: 20, changePercent: 0, week52High: 22, week52Low: 10 },
        bars: [
          { date: "2024-12-19", close: 10 },
          { date: "2025-12-19", close: 15 },
        ],
      },
    ]);
    const pe = grid.find((row) => row.def.id === "peTtm")!;
    assert.equal(pe.cells[0]!.best, false);
    assert.equal(pe.cells[1]!.best, true);
    const ret = grid.find((row) => row.def.id === "ret1Y")!;
    assert.equal(ret.cells[0]!.best, false);
    assert.equal(ret.cells[1]!.best, true);
  });
});
