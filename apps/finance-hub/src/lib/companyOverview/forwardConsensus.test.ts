import assert from "node:assert/strict";
import { describe, it } from "node:test";

import Database from "better-sqlite3";

import {
  consensusNetMarginPct,
  fyPlus1Estimate,
  impliedForwardFcf,
  impliedFcfSeries,
  labelForwardAnnualEstimates,
  mergeForwardConsensus,
  parseFmpAnnualEstimates,
  parseYahooEarningsTrend,
  trailingFcfMargin,
  upcomingConsensusEstimates,
} from "@/lib/companyOverview/forwardConsensusParse";
import {
  consensusCacheFreshness,
  readForwardConsensus,
  readForwardConsensusMany,
  writeForwardConsensus,
} from "@/lib/companyOverview/forwardConsensusStore";
import { applyFilters, EMPTY_FILTERS } from "@/lib/screener/filter";
import { buildScreenerForwardMetrics } from "@/lib/screener/forwardMetrics";
import type { ScreenerRow } from "@/lib/screener/types";
import { EMPTY_CITED } from "@/lib/screener/types";

const FMP_FIXTURE = [
  {
    date: "2025-12-31",
    revenueLow: 90,
    revenueAvg: 100,
    revenueHigh: 110,
    ebitdaAvg: 40,
    ebitAvg: 30,
    netIncomeAvg: 20,
    epsLow: 1.1,
    epsAvg: 1.2,
    epsHigh: 1.3,
    numAnalystsRevenue: 12,
    numAnalystsEps: 14,
  },
  {
    date: "2026-12-31",
    revenueAvg: 130,
    ebitdaAvg: 50,
    netIncomeAvg: 28,
    epsAvg: 1.6,
    epsLow: 1.4,
    epsHigh: 1.8,
    numAnalystsEps: 11,
  },
  {
    date: "2027-12-31",
    revenueAvg: 160,
    netIncomeAvg: 36,
    epsAvg: 2.0,
  },
  {
    date: "2028-12-31",
    revenueAvg: 190,
    epsAvg: 2.4,
  },
];

const YAHOO_FIXTURE = {
  quoteSummary: {
    result: [
      {
        earningsTrend: {
          trend: [
            {
              period: "0q",
              endDate: { fmt: "2026-12-31" },
              earningsEstimate: { avg: { raw: 0.42 }, low: { raw: 0.38 }, high: { raw: 0.47 }, numberOfAnalysts: { raw: 18 } },
              revenueEstimate: { avg: { raw: 1_200_000_000 }, low: { raw: 1_100_000_000 }, high: { raw: 1_300_000_000 }, numberOfAnalysts: { raw: 16 } },
            },
            {
              period: "+1q",
              endDate: "2027-03-31",
              earningsEstimate: { avg: { raw: 0.51 } },
              revenueEstimate: { avg: { raw: 1_350_000_000 } },
            },
            {
              period: "0y",
              earningsEstimate: { avg: { raw: 1.55 } },
              revenueEstimate: { avg: { raw: 5_000_000_000 } },
            },
            {
              period: "+1y",
              endDate: { fmt: "2027-12-31" },
              earningsEstimate: { avg: { raw: 2.05 }, low: { raw: 1.8 }, high: { raw: 2.3 }, numberOfAnalysts: { raw: 20 } },
              revenueEstimate: { avg: { raw: 6_200_000_000 } },
            },
            { period: "-1q", earningsEstimate: { avg: { raw: 0.3 } } },
          ],
        },
      },
    ],
  },
};

function blankCited() {
  return { ...EMPTY_CITED, peers: [] };
}

function screenerRow(partial: Partial<ScreenerRow> & Pick<ScreenerRow, "ticker">): ScreenerRow {
  const blank = blankCited;
  return {
    name: partial.ticker,
    inSp500: true,
    origin: "sp500",
    cik: null,
    sector: blank(),
    industry: blank(),
    blurb: blank(),
    marketCap: blank(),
    peTrailing: blank(),
    peForward: blank(),
    peg: blank(),
    psTrailing: blank(),
    psForward: blank(),
    peSchwab: blank(),
    revenueTtm: blank(),
    epsTtm: blank(),
    fwdEpsFy1: blank(),
    fwdPe: blank(),
    fwdRevFy1: blank(),
    fwdRevGrowthPct: blank(),
    fwdEbitdaFy1: blank(),
    impliedFwdFcf: blank(),
    impliedFwdFcfYieldPct: blank(),
    corrSpy: { "3m": blank(), "1y": blank(), "3y": blank() },
    corrQqq: { "3m": blank(), "1y": blank(), "3y": blank() },
    corrJoint: { "3m": blank(), "1y": blank(), "3y": blank() },
    war: blank(),
    warUnverified: false,
    warNote: null,
    sizeRank: null,
    ...partial,
  };
}

describe("FMP annual consensus parsing", () => {
  it("reads low/avg/high bands and analyst counts, then labels FY+1E after the last reported year", () => {
    const parsed = parseFmpAnnualEstimates(FMP_FIXTURE);
    assert.equal(parsed.length, 4);
    assert.equal(parsed[0]?.revenueAvg, 100);
    assert.equal(parsed[0]?.epsLow, 1.1);
    assert.equal(parsed[0]?.numAnalystsEps, 14);
    const labeled = labelForwardAnnualEstimates(parsed, {
      lastReportedEnd: "2025-12-31",
      lastReportedFy: 2025,
      today: "2026-12-22",
    });
    assert.deepEqual(
      labeled.map((row) => row.label),
      ["FY+1E", "FY+2E", "FY+3E"],
    );
    assert.equal(labeled[0]?.date, "2026-12-31");
    assert.equal(labeled[0]?.epsAvg, 1.6);
  });

  it("does not invent rows from an empty or error payload", () => {
    assert.deepEqual(parseFmpAnnualEstimates(null), []);
    assert.deepEqual(parseFmpAnnualEstimates({ "Error Message": "Invalid API KEY" }), []);
  });
});

describe("Yahoo earningsTrend parsing", () => {
  it("extracts 0q, +1q, 0y, and +1y EPS and revenue consensus", () => {
    const trend = parseYahooEarningsTrend(YAHOO_FIXTURE);
    assert.deepEqual(
      trend.map((row) => row.period),
      ["0q", "+1q", "0y", "+1y"],
    );
    assert.equal(trend[0]?.eps.avg, 0.42);
    assert.equal(trend[0]?.revenue.avg, 1_200_000_000);
    assert.equal(trend[0]?.eps.numAnalysts, 18);
    assert.equal(trend[3]?.eps.high, 2.3);
  });
});

describe("consensus merge and upcoming estimates", () => {
  it("prefers Yahoo 0q for the upcoming print and FMP FY+1E for annual forward metrics", () => {
    const snapshot = mergeForwardConsensus({
      symbol: "PLTR",
      fmpAnnual: labelForwardAnnualEstimates(parseFmpAnnualEstimates(FMP_FIXTURE), {
        lastReportedEnd: "2025-12-31",
        today: "2026-12-22",
      }),
      yahooTrend: parseYahooEarningsTrend(YAHOO_FIXTURE),
      lastPrice: 80,
      yahooMarketCap: 180_000_000_000,
      fetchedAt: "2026-12-22T00:00:00.000Z",
    });
    const upcoming = upcomingConsensusEstimates(snapshot);
    assert.equal(upcoming.source, "yahoo_0q");
    assert.equal(upcoming.epsEstimate, 0.42);
    assert.equal(upcoming.revenueEstimate, 1_200_000_000);
    const fy1 = fyPlus1Estimate(snapshot);
    assert.equal(fy1.source, "fmp");
    assert.equal(fy1.epsAvg, 1.6);
    assert.equal(fy1.revenueAvg, 130);
  });

  it("falls back to Yahoo +1y when FMP annual consensus is missing", () => {
    const snapshot = mergeForwardConsensus({
      symbol: "PLTR",
      fmpAnnual: [],
      yahooTrend: parseYahooEarningsTrend(YAHOO_FIXTURE),
      lastPrice: 80,
      yahooMarketCap: null,
      fetchedAt: "2026-12-22T00:00:00.000Z",
    });
    const fy1 = fyPlus1Estimate(snapshot);
    assert.equal(fy1.source, "yahoo_+1y");
    assert.equal(fy1.epsAvg, 2.05);
    assert.equal(fy1.ebitdaAvg, null);
  });
});

describe("implied FCF modeled math", () => {
  it("returns null unless trailing FCF, revenue > 0, and consensus revenue are all present", () => {
    assert.equal(trailingFcfMargin(null, 100), null);
    assert.equal(trailingFcfMargin(20, null), null);
    assert.equal(trailingFcfMargin(20, 0), null);
    assert.equal(trailingFcfMargin(20, -5), null);
    assert.equal(trailingFcfMargin(25, 100), 0.25);
    assert.equal(impliedForwardFcf(null, 0.25), null);
    assert.equal(impliedForwardFcf(200, null), null);
    assert.equal(impliedForwardFcf(200, 0.25), 50);
    assert.equal(consensusNetMarginPct(20, 100), 20);
    assert.equal(consensusNetMarginPct(20, 0), null);
  });

  it("keeps a negative trailing margin and never labels the result as consensus", () => {
    const annual = labelForwardAnnualEstimates(parseFmpAnnualEstimates(FMP_FIXTURE), {
      lastReportedEnd: "2025-12-31",
      today: "2026-12-22",
    });
    const series = impliedFcfSeries(annual, trailingFcfMargin(-10, 100));
    assert.equal(series[0]?.impliedFcf, -13);
    assert.equal(series[0]?.label, "FY+1E");
  });

  it("falls back to Yahoo +1y revenue for modeled implied FCF when FMP annual is missing", () => {
    const series = impliedFcfSeries([], 0.25, parseYahooEarningsTrend(YAHOO_FIXTURE));
    assert.equal(series.length, 1);
    assert.equal(series[0]?.label, "FY+1E");
    assert.equal(series[0]?.impliedFcf, 1_550_000_000);
  });
});

describe("SQLite consensus cache", () => {
  it("stores and reads by indexed symbol lookup", () => {
    const db = new Database(":memory:");
    const snapshot = mergeForwardConsensus({
      symbol: "aapl",
      fmpAnnual: parseFmpAnnualEstimates(FMP_FIXTURE),
      yahooTrend: parseYahooEarningsTrend(YAHOO_FIXTURE),
      lastPrice: 190,
      yahooMarketCap: 3_000_000_000_000,
      fetchedAt: "2026-12-22T00:00:00.000Z",
    });
    writeForwardConsensus(db, {
      symbol: "AAPL",
      payload: snapshot,
      fetchedAt: "2026-12-22T00:00:00.000Z",
      expiresAt: "2026-12-23T00:00:00.000Z",
    });
    const hit = readForwardConsensus(db, "aapl");
    assert.equal(hit?.payload.yahooTrend[0]?.eps.avg, 0.42);
    const many = readForwardConsensusMany(db, ["AAPL", "MSFT"]);
    assert.equal(many.has("AAPL"), true);
    assert.equal(many.has("MSFT"), false);
    assert.equal(consensusCacheFreshness(hit!, Date.parse("2026-12-22T12:00:00.000Z")), "fresh");
    db.close();
  });
});

describe("screener forward metrics filter and sort inputs", () => {
  it("builds FY+1E metrics and modeled implied FCF from cache plus SEC trailing margin", () => {
    const snapshot = mergeForwardConsensus({
      symbol: "AAA",
      fmpAnnual: parseFmpAnnualEstimates(FMP_FIXTURE),
      yahooTrend: parseYahooEarningsTrend(YAHOO_FIXTURE),
      lastPrice: 32,
      yahooMarketCap: 1_000,
      fetchedAt: "2026-12-22T00:00:00.000Z",
    });
    const metrics = buildScreenerForwardMetrics({
      snapshot,
      xbrl: {
        cik: "1",
        entityName: "AAA",
        annual: [
          {
            periodEnd: "2025-12-31",
            fy: 2025,
            fp: "FY",
            label: "FY 2025",
            form: "10-K",
            revenue: 100,
            costOfRevenue: null,
            grossProfit: null,
            operatingIncome: null,
            netIncome: 20,
            netMarginPct: 20,
            totalDebt: null,
            cash: null,
            operatingCashFlow: 30,
            capex: 5,
            freeCashFlow: 25,
            dilutedEps: 1.2,
          },
        ],
        quarterly: [],
      },
      lastPrice: 32,
      marketCap: 1_000,
      revenueTtm: 100,
    });
    assert.equal(metrics.fwdEpsFy1.valueNum, 1.6);
    assert.equal(metrics.fwdPe.valueNum, 20);
    assert.equal(metrics.fwdRevFy1.valueNum, 130);
    assert.equal(metrics.fwdRevGrowthPct.valueNum, 30);
    assert.equal(metrics.fwdEbitdaFy1.valueNum, 50);
    assert.equal(metrics.impliedFwdFcf.valueNum, 32.5);
    assert.equal(metrics.impliedFwdFcf.source, "implied_fcf_modeled");
    assert.equal(metrics.impliedFwdFcf.meta?.label, "Implied FCF (modeled)");
    assert.equal(metrics.impliedFwdFcfYieldPct.valueNum, 3.25);
  });

  it("leaves modeled FCF blank when trailing SEC margin cannot be computed", () => {
    const snapshot = mergeForwardConsensus({
      symbol: "AAA",
      fmpAnnual: parseFmpAnnualEstimates(FMP_FIXTURE),
      yahooTrend: [],
      lastPrice: 32,
      yahooMarketCap: 1_000,
      fetchedAt: "2026-12-22T00:00:00.000Z",
    });
    const metrics = buildScreenerForwardMetrics({
      snapshot,
      xbrl: null,
      lastPrice: 32,
      marketCap: 1_000,
      revenueTtm: 100,
    });
    assert.equal(metrics.impliedFwdFcf.valueNum, null);
    assert.equal(metrics.fwdEpsFy1.valueNum, 1.6);
  });

  it("filters and keeps sort keys for forward consensus fields", () => {
    const high = screenerRow({
      ticker: "HIGH",
      marketCap: { ...blankCited(), valueNum: 10 },
      fwdEpsFy1: { ...blankCited(), valueNum: 4, source: "fmp_consensus" },
      fwdPe: { ...blankCited(), valueNum: 12, source: "consensus_computed" },
      impliedFwdFcf: { ...blankCited(), valueNum: 80, source: "implied_fcf_modeled" },
    });
    const low = screenerRow({
      ticker: "LOW",
      marketCap: { ...blankCited(), valueNum: 10 },
      fwdEpsFy1: { ...blankCited(), valueNum: 1, source: "fmp_consensus" },
      fwdPe: { ...blankCited(), valueNum: 40, source: "consensus_computed" },
      impliedFwdFcf: { ...blankCited(), valueNum: 10, source: "implied_fcf_modeled" },
    });
    const blank = screenerRow({
      ticker: "NONE",
      marketCap: { ...blankCited(), valueNum: 10 },
    });
    const matched = applyFilters([high, low, blank], { ...EMPTY_FILTERS, fwdEpsMin: 2, requireCited: true });
    assert.deepEqual(
      matched.map((row) => row.ticker),
      ["HIGH"],
    );
    const byFcf = applyFilters([high, low, blank], { ...EMPTY_FILTERS, impliedFcfMin: 50, requireCited: true });
    assert.deepEqual(
      byFcf.map((row) => row.ticker),
      ["HIGH"],
    );
    const sorted = [low, high].slice().sort((a, b) => (b.fwdEpsFy1.valueNum ?? -Infinity) - (a.fwdEpsFy1.valueNum ?? -Infinity));
    assert.equal(sorted[0]?.ticker, "HIGH");
  });
});
