import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import {
  computeValuationCheck,
  DUAL_CLASS_EXPLANATION,
  fmpSourceFromSlice,
  mergeFmpValuation,
  relativeDivergence,
  secSourceFromSlice,
  secValuationFromCompanyFacts,
  VALUATION_MISMATCH_HEADLINE,
  yahooSourceFromSlice,
  type FmpValuationSlice,
  type SecValuationSlice,
  type YahooValuationSlice,
} from "@/lib/companyOverview/valuationCheck";
import {
  ensureValuationCheckSchema,
  readValuationCheck,
  valuationCheckCacheFreshness,
  writeValuationCheck,
} from "@/lib/companyOverview/valuationCheckStore";

const AVEX_YAHOO: YahooValuationSlice = {
  marketCap: 1.46e9,
  enterpriseValue: 2.45e9,
  sharesOutstanding: 69.2e6,
  totalDebt: 195.808e6,
  totalCash: 78.643e6,
};

const AVEX_SEC: SecValuationSlice = {
  totalDebt: 195.843e6,
  cash: 78.643e6,
  netDebt: 117.2e6,
  sharesOutstanding: 69.2e6,
  noncontrollingInterest: 871.6e6,
  periodEnd: "2026-09-30",
};

const AVEX_FMP_ALL_CLASS: FmpValuationSlice = {
  marketCap: 2.67e9,
  enterpriseValue: 2.79e9,
  sharesOutstanding: 126.77e6,
  totalDebt: 195.808e6,
  cash: 78.643e6,
};

function checkFrom(
  yahoo: YahooValuationSlice | null,
  fmp: FmpValuationSlice | null,
  sec: SecValuationSlice | null,
  fmpStatus: "ok" | "unavailable" = fmp ? "ok" : "unavailable",
  secStatus: "ok" | "unavailable" = sec ? "ok" : "unavailable",
) {
  return computeValuationCheck({
    yahoo: yahooSourceFromSlice(yahoo),
    fmp: fmpSourceFromSlice(fmp, fmpStatus, fmpStatus === "ok" ? null : "FMP unavailable"),
    sec: secSourceFromSlice(sec, secStatus, secStatus === "ok" ? null : "SEC EDGAR unavailable"),
    fetchedAt: "2026-12-23T00:00:00.000Z",
  });
}

describe("valuation cross-check", () => {
  it("does not warn when Yahoo and FMP agree within 10% and EV reconciles to net debt", () => {
    const yahoo: YahooValuationSlice = {
      marketCap: 100e9,
      enterpriseValue: 95e9,
      sharesOutstanding: 1e9,
      totalDebt: 5e9,
      totalCash: 10e9,
    };
    const fmp: FmpValuationSlice = {
      marketCap: 102e9,
      enterpriseValue: 96e9,
      sharesOutstanding: 1.02e9,
      totalDebt: 5.1e9,
      cash: 10.1e9,
    };
    const sec: SecValuationSlice = {
      totalDebt: 5e9,
      cash: 10e9,
      netDebt: -5e9,
      sharesOutstanding: 1e9,
      noncontrollingInterest: 0,
      periodEnd: "2026-09-30",
    };
    const result = checkFrom(yahoo, fmp, sec);
    assert.equal(result.hasWarning, false);
    assert.equal(result.verified, true);
    assert.equal(result.headline, null);
    assert.deepEqual(result.flags, []);
    assert.ok(result.sourcesMatched.includes("Yahoo vs FMP Market Cap"));
    assert.ok(result.sourcesMatched.includes("Yahoo EV vs live FMP/SEC EV"));
    assert.equal(result.marketCap.flagged, false);
    assert.ok((result.marketCap.divergencePct ?? 1) < 0.1);
    assert.equal(result.recommendation.confidence, "high");
    assert.equal(result.recommendation.marketCapBasis, "2-source consensus (Yahoo + FMP)");
    assert.equal(result.recommendation.enterpriseValueBasis, "2-source live EV (Yahoo + FMP/SEC)");
  });

  it("passes a PLTR-like live EV check even when FMP annual EV is a stale snapshot", () => {
    const yahoo: YahooValuationSlice = {
      marketCap: 495.8e9,
      enterpriseValue: 485.5e9,
      sharesOutstanding: 2.4e9,
      totalDebt: 0.2e9,
      totalCash: 10.5e9,
    };
    const fmp: FmpValuationSlice = {
      marketCap: 474.6e9,
      enterpriseValue: 420.0e9,
      sharesOutstanding: 2.39e9,
      totalDebt: 0.2e9,
      cash: 10.5e9,
    };
    const sec: SecValuationSlice = {
      totalDebt: 0.2e9,
      cash: 10.5e9,
      netDebt: -10.3e9,
      sharesOutstanding: 2.4e9,
      noncontrollingInterest: 117.119e6,
      periodEnd: "2026-09-30",
    };
    const result = checkFrom(yahoo, fmp, sec);
    const annualDiv = relativeDivergence(yahoo.enterpriseValue, fmp.enterpriseValue);
    assert.ok((annualDiv ?? 0) > 0.1);
    assert.equal(result.hasWarning, false);
    assert.equal(result.verified, true);
    assert.deepEqual(result.flags, []);
    assert.equal(result.enterpriseValue.flagged, false);
    assert.ok((result.marketCap.divergencePct ?? 1) < 0.1);
    assert.ok((result.enterpriseValue.divergencePct ?? 1) < 0.1);
    assert.equal(result.liveEnterpriseValue.fmpAnnualEv, 420.0e9);
    assert.equal(result.liveEnterpriseValue.fmpSecLiveEv, 474.6e9 + -10.3e9 + 117.119e6);
    assert.equal(result.recommendation.confidence, "high");
    assert.equal(result.recommendation.marketCapBasis, "2-source consensus (Yahoo + FMP)");
    assert.equal(result.recommendation.enterpriseValueBasis, "2-source live EV (Yahoo + FMP/SEC)");
    assert.equal(result.recommendation.recommendedEnterpriseValue, 485.5e9);
    assert.ok(Math.abs((result.recommendation.recommendedMarketCap ?? 0) - (495.8e9 + 474.6e9) / 2) < 1);
    assert.equal(result.recommendation.confidence, "high");
    assert.notEqual(result.recommendation.confidence, "reconciled");
  });

  it("flags Yahoo vs FMP market-cap divergence above 10%", () => {
    const yahoo: YahooValuationSlice = {
      marketCap: 100e9,
      enterpriseValue: 110e9,
      sharesOutstanding: 1e9,
      totalDebt: 12e9,
      totalCash: 2e9,
    };
    const fmp: FmpValuationSlice = {
      marketCap: 120e9,
      enterpriseValue: 111e9,
      sharesOutstanding: 1.01e9,
      totalDebt: 12e9,
      cash: 2e9,
    };
    const result = checkFrom(yahoo, fmp, {
      totalDebt: 12e9,
      cash: 2e9,
      netDebt: 10e9,
      sharesOutstanding: 1e9,
      noncontrollingInterest: null,
      periodEnd: "2026-09-30",
    });
    assert.equal(result.hasWarning, true);
    assert.equal(result.verified, false);
    assert.ok(result.flags.includes("market_cap_source_divergence"));
    assert.equal(result.headline, VALUATION_MISMATCH_HEADLINE);
    assert.ok((result.marketCap.divergencePct ?? 0) > 0.1);
    assert.equal(result.marketCap.leftValue, 100e9);
    assert.equal(result.marketCap.rightValue, 120e9);
  });

  it("flags AVEX dual-class / Up-C mismatch from EV − Market Cap vs SEC net debt", () => {
    const result = checkFrom(AVEX_YAHOO, AVEX_FMP_ALL_CLASS, AVEX_SEC);
    assert.equal(result.hasWarning, true);
    assert.equal(result.verified, false);
    assert.ok(result.flags.includes("capital_structure_mismatch"));
    assert.ok(result.flags.includes("market_cap_source_divergence"));
    assert.equal(result.capitalStructure.impliedEvMinusMarketCap, 0.99e9);
    assert.equal(result.capitalStructure.netDebt, 117.2e6);
    assert.equal(result.capitalStructure.netDebtSource, "sec");
    assert.ok((result.capitalStructure.gap ?? 0) > 50e6);
    assert.ok((result.capitalStructure.gapPctOfMax ?? 0) > 0.15);
    assert.equal(result.headline, VALUATION_MISMATCH_HEADLINE);
    assert.ok((result.explanation ?? "").includes(DUAL_CLASS_EXPLANATION));
    const yahoo = result.sourcesChecked.find((row) => row.id === "yahoo");
    const fmp = result.sourcesChecked.find((row) => row.id === "fmp");
    const sec = result.sourcesChecked.find((row) => row.id === "sec");
    assert.equal(yahoo?.marketCap, 1.46e9);
    assert.equal(yahoo?.enterpriseValue, 2.45e9);
    assert.equal(yahoo?.sharesOutstanding, 69.2e6);
    assert.equal(fmp?.marketCap, 2.67e9);
    assert.equal(sec?.netDebt, 117.2e6);
    assert.equal(sec?.noncontrollingInterest, 871.6e6);
    assert.equal(result.recommendation.confidence, "reconciled");
    assert.equal(result.recommendation.recommendedMarketCap, 1.46e9 + 871.6e6);
    assert.equal(result.recommendation.recommendedEnterpriseValue, 2.45e9);
    assert.equal(
      result.recommendation.marketCapBasis,
      "Reconciled Total Equity (Yahoo Class A + SEC Noncontrolling Interest)",
    );
    assert.ok(result.recommendation.solutionHeadline.includes("Use Enterprise Value"));
    assert.ok(result.recommendation.solutionHeadline.includes("Class-A only"));
    assert.ok(result.recommendation.guidance.includes("EV/Sales"));
    assert.ok(result.recommendation.guidance.includes("trailing P/E"));
    const reconstructed = 1.46e9 + 871.6e6 + 117.2e6;
    assert.ok((relativeDivergence(reconstructed, 2.45e9) ?? 1) < 0.01);
  });

  it("resolves a 2-of-3 Market Cap mismatch by keeping the matching pair and naming the outlier", () => {
    const yahoo: YahooValuationSlice = {
      marketCap: 100e9,
      enterpriseValue: 110e9,
      sharesOutstanding: 1e9,
      totalDebt: 12e9,
      totalCash: 2e9,
    };
    const fmp: FmpValuationSlice = {
      marketCap: 130e9,
      enterpriseValue: 140e9,
      sharesOutstanding: 1.3e9,
      totalDebt: 12e9,
      cash: 2e9,
    };
    const sec: SecValuationSlice = {
      totalDebt: 12e9,
      cash: 2e9,
      netDebt: 10e9,
      sharesOutstanding: 1.01e9,
      noncontrollingInterest: 0,
      periodEnd: "2026-09-30",
    };
    const result = checkFrom(yahoo, fmp, sec);
    assert.equal(result.hasWarning, true);
    assert.ok(result.flags.includes("market_cap_source_divergence"));
    assert.equal(result.recommendation.outlierSource, "FMP");
    assert.ok(result.recommendation.matchingSources.includes("Yahoo"));
    assert.ok(result.recommendation.matchingSources.includes("SEC Shares × Price"));
    assert.ok(Math.abs((result.recommendation.recommendedMarketCap ?? 0) - (100e9 + 101e9) / 2) < 1);
    assert.ok(result.recommendation.solutionHeadline.includes("outlier"));
    assert.ok(result.recommendation.guidance.includes("FMP"));
  });

  it("still flags the AVEX capital-structure gap when FMP is unavailable and never invents FMP figures", () => {
    const result = checkFrom(AVEX_YAHOO, null, AVEX_SEC, "unavailable", "ok");
    assert.equal(result.hasWarning, true);
    assert.ok(result.flags.includes("capital_structure_mismatch"));
    assert.equal(result.verified, false);
    const fmp = result.sourcesChecked.find((row) => row.id === "fmp");
    assert.equal(fmp?.status, "unavailable");
    assert.equal(fmp?.marketCap, null);
    assert.equal(fmp?.enterpriseValue, null);
    assert.equal(fmp?.sharesOutstanding, null);
    assert.equal(result.marketCap.comparable, false);
    assert.equal(result.marketCap.rightValue, null);
  });

  it("degrades cleanly when SEC is unavailable and does not fabricate net debt", () => {
    const yahoo: YahooValuationSlice = {
      marketCap: 50e9,
      enterpriseValue: 52e9,
      sharesOutstanding: 500e6,
      totalDebt: null,
      totalCash: null,
    };
    const fmp: FmpValuationSlice = {
      marketCap: 51e9,
      enterpriseValue: 52.5e9,
      sharesOutstanding: 505e6,
      totalDebt: null,
      cash: null,
    };
    const result = checkFrom(yahoo, fmp, null, "ok", "unavailable");
    const sec = result.sourcesChecked.find((row) => row.id === "sec");
    assert.equal(sec?.status, "unavailable");
    assert.equal(sec?.netDebt, null);
    assert.equal(sec?.totalDebt, null);
    assert.equal(result.capitalStructure.comparable, false);
    assert.equal(result.capitalStructure.netDebt, null);
    assert.equal(result.hasWarning, false);
    assert.equal(result.verified, true);
  });

  it("does not treat a 10% market-cap gap as a warning", () => {
    const div = relativeDivergence(100, 110);
    assert.ok(div != null);
    assert.equal(Number(div.toFixed(10)), 0.0909090909);
    const exact = relativeDivergence(90, 100);
    assert.equal(exact, 0.1);
    const yahoo: YahooValuationSlice = {
      marketCap: 90,
      enterpriseValue: 100,
      sharesOutstanding: 10,
      totalDebt: 10,
      totalCash: 0,
    };
    const fmp: FmpValuationSlice = {
      marketCap: 100,
      enterpriseValue: 100,
      sharesOutstanding: 10,
      totalDebt: 10,
      cash: 0,
    };
    const result = checkFrom(yahoo, fmp, {
      totalDebt: 10,
      cash: 0,
      netDebt: 10,
      sharesOutstanding: 10,
      noncontrollingInterest: null,
      periodEnd: "2026-09-30",
    });
    assert.equal(result.marketCap.flagged, false);
  });

  it("parses FMP profile, enterprise values, and shares-float without inventing blanks", () => {
    const merged = mergeFmpValuation(
      [{ marketCap: 1_450_000_000 }],
      [
        {
          date: "2026-09-30",
          numberOfShares: 126_770_000,
          marketCapitalization: 2_670_000_000,
          minusCashAndCashEquivalents: 78_643_000,
          addTotalDebt: 195_808_000,
          enterpriseValue: 2_787_165_000,
        },
      ],
      [{ outstandingShares: 126_770_000 }],
    );
    assert.equal(merged.marketCap, 1_450_000_000);
    assert.equal(merged.enterpriseValue, 2_787_165_000);
    assert.equal(merged.sharesOutstanding, 126_770_000);
    const empty = mergeFmpValuation(null, null, null);
    assert.equal(empty.marketCap, null);
    assert.equal(empty.enterpriseValue, null);
    assert.equal(empty.sharesOutstanding, null);
  });

  it("reads AVEX-like SEC cash, debt including leases, and redeemable NCI", () => {
    const payload = {
      cik: 2096300,
      entityName: "AEVEX Corp.",
      facts: {
        "us-gaap": {
          Revenues: {
            units: {
              USD: [
                {
                  start: "2026-07-01",
                  end: "2026-09-30",
                  val: 10,
                  form: "10-Q",
                  fy: 2026,
                  fp: "Q3",
                  filed: "2026-11-12",
                },
              ],
            },
          },
          CashAndCashEquivalentsAtCarryingValue: {
            units: { USD: [{ end: "2026-09-30", val: 78_643_000, form: "10-Q", filed: "2026-11-12" }] },
          },
          LongTermDebtCurrent: {
            units: { USD: [{ end: "2026-09-30", val: 4_375_000, form: "10-Q", filed: "2026-11-12" }] },
          },
          LongTermDebtNoncurrent: {
            units: { USD: [{ end: "2026-09-30", val: 168_122_000, form: "10-Q", filed: "2026-11-12" }] },
          },
          OperatingLeaseLiability: {
            units: { USD: [{ end: "2026-09-30", val: 23_311_000, form: "10-Q", filed: "2026-11-12" }] },
          },
          RedeemableNoncontrollingInterestEquityCarryingAmount: {
            units: { USD: [{ end: "2026-09-30", val: 871_630_000, form: "10-Q", filed: "2026-11-12" }] },
          },
          CommonStockSharesOutstanding: {
            units: { shares: [{ end: "2026-03-31", val: 1000, form: "10-Q", filed: "2026-05-20" }] },
          },
          WeightedAverageNumberOfDilutedSharesOutstanding: {
            units: {
              shares: [
                {
                  start: "2026-07-01",
                  end: "2026-09-30",
                  val: 59_652_151,
                  form: "10-Q",
                  filed: "2026-11-12",
                },
              ],
            },
          },
        },
      },
    };
    const slice = secValuationFromCompanyFacts(payload, 69.2e6);
    assert.equal(slice.cash, 78_643_000);
    assert.equal(slice.totalDebt, 4_375_000 + 168_122_000 + 23_311_000);
    assert.equal(slice.netDebt, 4_375_000 + 168_122_000 + 23_311_000 - 78_643_000);
    assert.equal(slice.noncontrollingInterest, 871_630_000);
    assert.equal(slice.sharesOutstanding, 59_652_151);
  });

  it("round-trips the SQLite cache and treats a 24h-old row as expired", () => {
    const db = new Database(":memory:");
    ensureValuationCheckSchema(db);
    const payload = checkFrom(AVEX_YAHOO, AVEX_FMP_ALL_CLASS, AVEX_SEC);
    writeValuationCheck(db, {
      symbol: "avex",
      payload,
      fetchedAt: "2026-12-22T00:00:00.000Z",
      expiresAt: "2026-12-23T00:00:00.000Z",
    });
    const row = readValuationCheck(db, "AVEX");
    assert.ok(row);
    assert.equal(row?.payload.hasWarning, true);
    assert.equal(row?.payload.recommendation.confidence, "reconciled");
    assert.equal(row?.parserVersion, 2);
    assert.equal(valuationCheckCacheFreshness(row!, Date.parse("2026-12-22T12:00:00.000Z")), "fresh");
    assert.equal(valuationCheckCacheFreshness(row!, Date.parse("2026-12-23T00:00:01.000Z")), "expired");
  });
});
