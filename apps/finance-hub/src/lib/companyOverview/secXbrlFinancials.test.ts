import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { buildAnnualEpsSeries, buildQuarterlyEpsSeries } from "@/lib/companyOverview/epsSeries";
import { filterCompanyFilings, filingMatchesFilter, listCompanyFilings, listRecentFilings } from "@/lib/companyOverview/filingsList";
import { buildProfitWaterfall } from "@/lib/companyOverview/financialsWaterfall";
import {
  dedupeDurationFacts,
  parseCompanyFactsFinancials,
  pickDurationSeries,
} from "@/lib/companyOverview/secXbrlFinancials";
import {
  cacheFreshness,
  ensureSecXbrlSchema,
  readXbrlCacheByCik,
  readXbrlCacheBySymbol,
  writeXbrlCache,
} from "@/lib/companyOverview/secXbrlStore";
import type { SecFact } from "@/lib/screener/secTtm";

function duration(
  start: string,
  end: string,
  val: number,
  extra?: Partial<SecFact>,
): SecFact {
  return { start, end, val, form: extra?.form ?? "10-Q", fp: extra?.fp, fy: extra?.fy, filed: extra?.filed, frame: extra?.frame, accn: extra?.accn };
}

function instant(end: string, val: number, extra?: Partial<SecFact>): SecFact {
  return { end, val, form: extra?.form ?? "10-Q", fy: extra?.fy, fp: extra?.fp, filed: extra?.filed ?? end };
}

function concept(units: Record<string, SecFact[]>) {
  return { units };
}

function factsPayload(gaap: Record<string, { units: Record<string, SecFact[]> }>) {
  return { cik: 1321655, entityName: "Palantir", facts: { "us-gaap": gaap } };
}

describe("XBRL tag selection and dedup", () => {
  it("keeps the latest framed duration fact for the same start and end", () => {
    const rows = dedupeDurationFacts([
      duration("2024-01-01", "2024-03-31", 10, { filed: "2024-05-01", form: "10-Q" }),
      duration("2024-01-01", "2024-03-31", 12, { filed: "2024-08-01", form: "10-Q", frame: "CY2024Q1" }),
      duration("2024-01-01", "2024-03-31", 11, { filed: "2025-05-01", form: "10-Q" }),
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.val, 12);
  });

  it("prefers ASC 606 revenue and fills later gaps from Revenues", () => {
    const payload = factsPayload({
      RevenueFromContractWithCustomerExcludingAssessedTax: concept({
        USD: [duration("2023-01-01", "2023-12-31", 100, { form: "10-K", fp: "FY", fy: 2023 })],
      }),
      Revenues: concept({
        USD: [
          duration("2023-01-01", "2023-12-31", 999, { form: "10-K", fp: "FY", fy: 2023 }),
          duration("2024-01-01", "2024-12-31", 140, { form: "10-K", fp: "FY", fy: 2024 }),
        ],
      }),
    });
    const series = pickDurationSeries(payload, ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues"], "annual");
    assert.equal(series.get("2023-12-31")?.val, 100);
    assert.equal(series.get("2023-12-31")?.concept, "RevenueFromContractWithCustomerExcludingAssessedTax");
    assert.equal(series.get("2024-12-31")?.val, 140);
    assert.equal(series.get("2024-12-31")?.concept, "Revenues");
  });
});

describe("annual and quarterly series extraction", () => {
  const payload = factsPayload({
    Revenues: concept({
      USD: [
        duration("2022-01-01", "2022-12-31", 200, { form: "10-K", fp: "FY", fy: 2022 }),
        duration("2023-01-01", "2023-12-31", 250, { form: "10-K", fp: "FY", fy: 2023 }),
        duration("2024-01-01", "2024-12-31", 400, { form: "10-K", fp: "FY", fy: 2024 }),
        duration("2024-01-01", "2024-03-31", 80, { form: "10-Q", fp: "Q1", fy: 2024 }),
        duration("2024-04-01", "2024-06-30", 90, { form: "10-Q", fp: "Q2", fy: 2024 }),
        duration("2024-07-01", "2024-09-30", 100, { form: "10-Q", fp: "Q3", fy: 2024 }),
      ],
    }),
    CostOfRevenue: concept({
      USD: [
        duration("2024-01-01", "2024-12-31", 160, { form: "10-K", fp: "FY", fy: 2024 }),
        duration("2024-01-01", "2024-03-31", 32, { form: "10-Q", fp: "Q1", fy: 2024 }),
        duration("2024-04-01", "2024-06-30", 36, { form: "10-Q", fp: "Q2", fy: 2024 }),
        duration("2024-07-01", "2024-09-30", 40, { form: "10-Q", fp: "Q3", fy: 2024 }),
      ],
    }),
    GrossProfit: concept({
      USD: [duration("2024-01-01", "2024-12-31", 240, { form: "10-K", fp: "FY", fy: 2024 })],
    }),
    OperatingIncomeLoss: concept({
      USD: [duration("2024-01-01", "2024-12-31", 80, { form: "10-K", fp: "FY", fy: 2024 })],
    }),
    NetIncomeLoss: concept({
      USD: [
        duration("2023-01-01", "2023-12-31", 25, { form: "10-K", fp: "FY", fy: 2023 }),
        duration("2024-01-01", "2024-12-31", 40, { form: "10-K", fp: "FY", fy: 2024 }),
        duration("2024-01-01", "2024-03-31", 8, { form: "10-Q", fp: "Q1", fy: 2024 }),
        duration("2024-04-01", "2024-06-30", 9, { form: "10-Q", fp: "Q2", fy: 2024 }),
        duration("2024-07-01", "2024-09-30", 10, { form: "10-Q", fp: "Q3", fy: 2024 }),
      ],
    }),
    NetCashProvidedByUsedInOperatingActivities: concept({
      USD: [duration("2024-01-01", "2024-12-31", 70, { form: "10-K", fp: "FY", fy: 2024 })],
    }),
    PaymentsToAcquirePropertyPlantAndEquipment: concept({
      USD: [duration("2024-01-01", "2024-12-31", 15, { form: "10-K", fp: "FY", fy: 2024 })],
    }),
    EarningsPerShareDiluted: concept({
      "USD/shares": [
        duration("2024-01-01", "2024-12-31", 1.25, { form: "10-K", fp: "FY", fy: 2024 }),
        duration("2024-07-01", "2024-09-30", 0.3, { form: "10-Q", fp: "Q3", fy: 2024 }),
      ],
    }),
    CashAndCashEquivalentsAtCarryingValue: concept({
      USD: [instant("2024-12-31", 50, { form: "10-K", fy: 2024, fp: "FY" })],
    }),
    ShortTermInvestments: concept({
      USD: [instant("2024-12-31", 20, { form: "10-K", fy: 2024, fp: "FY" })],
    }),
    LongTermDebtCurrent: concept({
      USD: [instant("2024-12-31", 5, { form: "10-K", fy: 2024, fp: "FY" })],
    }),
    LongTermDebtNoncurrent: concept({
      USD: [instant("2024-12-31", 30, { form: "10-K", fy: 2024, fp: "FY" })],
    }),
    OperatingLeaseLiability: concept({
      USD: [instant("2024-12-31", 7, { form: "10-K", fy: 2024, fp: "FY" })],
    }),
  });

  it("extracts annual figures and leaves missing tags null", () => {
    const parsed = parseCompanyFactsFinancials(payload);
    assert.equal(parsed.annual.length, 3);
    const fy22 = parsed.annual.find((row) => row.fy === 2022)!;
    const fy24 = parsed.annual.find((row) => row.fy === 2024)!;
    assert.equal(fy22.revenue, 200);
    assert.equal(fy22.costOfRevenue, null);
    assert.equal(fy22.netIncome, null);
    assert.equal(fy22.freeCashFlow, null);
    assert.equal(fy24.revenue, 400);
    assert.equal(fy24.grossProfit, 240);
    assert.equal(fy24.netIncome, 40);
    assert.equal(fy24.netMarginPct, 10);
    assert.equal(fy24.cash, 70);
    assert.equal(fy24.totalDebt, 42);
    assert.equal(fy24.operatingCashFlow, 70);
    assert.equal(fy24.capex, 15);
    assert.equal(fy24.freeCashFlow, 55);
    assert.equal(fy24.dilutedEps, 1.25);
  });

  it("reconstructs Q4 flow items from FY minus Q1-Q3 and leaves EPS null", () => {
    const parsed = parseCompanyFactsFinancials(payload);
    const q4 = parsed.quarterly.find((row) => row.fp === "Q4" && row.fy === 2024);
    assert.ok(q4);
    assert.equal(q4!.revenue, 130);
    assert.equal(q4!.costOfRevenue, 52);
    assert.equal(q4!.netIncome, 13);
    assert.equal(q4!.dilutedEps, null);
    const q3 = parsed.quarterly.find((row) => row.fp === "Q3" && row.fy === 2024)!;
    assert.equal(q3.revenue, 100);
    assert.equal(q3.dilutedEps, 0.3);
    assert.equal(q3.costOfRevenue, 40);
    assert.equal(q3.grossProfit, 60);
  });

  it("labels comparative periods from the period end, not the filing fiscal year", () => {
    const parsed = parseCompanyFactsFinancials(
      factsPayload({
        Revenues: concept({
          USD: [
            duration("2023-01-01", "2023-12-31", 100, { form: "10-K", fp: "FY", fy: 2025 }),
            duration("2024-01-01", "2024-12-31", 140, { form: "10-K", fp: "FY", fy: 2025 }),
            duration("2025-01-01", "2025-12-31", 180, { form: "10-K", fp: "FY", fy: 2025 }),
            duration("2023-04-01", "2023-06-30", 30, { form: "10-Q", fp: "Q2", fy: 2025 }),
            duration("2025-04-01", "2025-06-30", 50, { form: "10-Q", fp: "Q2", fy: 2025 }),
          ],
        }),
      }),
    );
    assert.deepEqual(
      parsed.annual.map((row) => [row.label, row.periodEnd, row.revenue]),
      [
        ["FY 2023", "2023-12-31", 100],
        ["FY 2024", "2024-12-31", 140],
        ["FY 2025", "2025-12-31", 180],
      ],
    );
    const q2_2023 = parsed.quarterly.find((row) => row.periodEnd === "2023-06-30");
    const q2_2025 = parsed.quarterly.find((row) => row.periodEnd === "2025-06-30");
    assert.equal(q2_2023?.label, "Q2 2023");
    assert.equal(q2_2025?.label, "Q2 2025");
  });

  it("keeps off-calendar Q1 labels when fy is the following year", () => {
    const parsed = parseCompanyFactsFinancials(
      factsPayload({
        Revenues: concept({
          USD: [duration("2023-10-01", "2023-12-30", 90, { form: "10-Q", fp: "Q1", fy: 2024 })],
        }),
      }),
    );
    assert.equal(parsed.quarterly[0]?.label, "Q1 2024");
  });

  it("does not invent a quarter when a required input is missing", () => {
    const parsed = parseCompanyFactsFinancials(
      factsPayload({
        Revenues: concept({
          USD: [
            duration("2024-01-01", "2024-12-31", 400, { form: "10-K", fp: "FY", fy: 2024 }),
            duration("2024-01-01", "2024-03-31", 80, { form: "10-Q", fp: "Q1", fy: 2024 }),
            duration("2024-07-01", "2024-09-30", 100, { form: "10-Q", fp: "Q3", fy: 2024 }),
          ],
        }),
      }),
    );
    assert.equal(parsed.quarterly.some((row) => row.fp === "Q4"), false);
  });
});

describe("waterfall math", () => {
  it("walks revenue through net income with signed deltas", () => {
    const steps = buildProfitWaterfall({
      revenue: 400,
      costOfRevenue: 160,
      grossProfit: 240,
      operatingIncome: 80,
      netIncome: 40,
    });
    assert.deepEqual(
      steps.map((step) => [step.key, step.value]),
      [
        ["revenue", 400],
        ["costOfRevenue", -160],
        ["grossProfit", 240],
        ["opex", -160],
        ["operatingIncome", 80],
        ["belowOp", -40],
        ["netIncome", 40],
      ],
    );
    const cost = steps.find((step) => step.key === "costOfRevenue")!;
    assert.equal(cost.base, 240);
    assert.equal(cost.rise, 160);
  });

  it("leaves a step null when an input is missing", () => {
    const steps = buildProfitWaterfall({
      revenue: 100,
      costOfRevenue: null,
      grossProfit: null,
      operatingIncome: 20,
      netIncome: 10,
    });
    assert.equal(steps.find((step) => step.key === "costOfRevenue")!.value, null);
    assert.equal(steps.find((step) => step.key === "grossProfit")!.value, null);
    assert.equal(steps.find((step) => step.key === "opex")!.value, null);
    assert.equal(steps.find((step) => step.key === "belowOp")!.value, -10);
  });
});

describe("filing filters", () => {
  const filings = listCompanyFilings(
    {
      form: ["10-K", "10-Q", "8-K", "4", "DEF 14A", "S-3"],
      filingDate: ["2025-02-01", "2025-05-01", "2025-06-01", "2025-06-02", "2025-04-01", "2025-03-01"],
      reportDate: ["2024-12-31", "2025-03-31", "", "", "", ""],
      accessionNumber: ["a", "b", "c", "d", "e", "f"],
      primaryDocument: ["k.htm", "q.htm", "8k.htm", "form4.xml", "proxy.htm", "s3.htm"],
      primaryDocDescription: ["Annual report", "Quarterly report", "Current report", "Insider", "Proxy", "Shelf"],
    },
    1321655,
    20,
  );

  it("classifies forms into the requested pills", () => {
    assert.equal(filingMatchesFilter("10-K/A", "10-K"), true);
    assert.equal(filingMatchesFilter("4/A", "form4"), true);
    assert.equal(filingMatchesFilter("DEF 14A", "proxy"), true);
    assert.equal(filingMatchesFilter("10-Q", "proxy"), false);
    assert.equal(filterCompanyFilings(filings, "8-K", "").map((row) => row.form).join(","), "8-K");
    assert.equal(filterCompanyFilings(filings, "proxy", "").length, 2);
  });

  it("searches description, form, and dates", () => {
    const rows = filterCompanyFilings(filings, "all", "annual");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.reportDate, "2024-12-31");
    assert.equal(filterCompanyFilings(filings, "all", "quarter").map((row) => row.form).join(","), "10-Q");
    assert.match(rows[0]!.documentUrl, /sec\.gov\/Archives\/edgar\/data\/1321655\//);
  });

  it("keeps listRecentFilings operating-first behavior", () => {
    const recent = listRecentFilings(
      {
        form: ["4", "10-Q"],
        filingDate: ["2025-12-01", "2025-11-01"],
        accessionNumber: ["0001-23-000001", "0001-23-000002"],
        primaryDocument: ["a.xml", "b.htm"],
      },
      1321655,
      10,
    );
    assert.equal(recent[0]!.form, "10-Q");
    assert.equal(recent[1]!.form, "4");
  });
});

describe("EPS series", () => {
  it("prefers SEC actuals and Finnhub estimates without inventing consensus", () => {
    const quarterly = buildQuarterlyEpsSeries(
      [
        {
          periodEnd: "2024-09-30",
          fy: 2024,
          fp: "Q3",
          label: "Q3 2024",
          form: "10-Q",
          revenue: null,
          costOfRevenue: null,
          grossProfit: null,
          operatingIncome: null,
          netIncome: null,
          netMarginPct: null,
          totalDebt: null,
          cash: null,
          operatingCashFlow: null,
          capex: null,
          freeCashFlow: null,
          dilutedEps: 0.3,
        },
      ],
      [{ actual: 0.28, estimate: 0.25, period: "2024-09-30", quarter: 3, year: 2024, surprisePercent: 12 }],
    );
    assert.equal(quarterly[0]!.actual, 0.3);
    assert.equal(quarterly[0]!.estimate, 0.25);
    assert.equal(quarterly[0]!.result, "beat");

    const annual = buildAnnualEpsSeries(
      [
        {
          periodEnd: "2024-12-31",
          fy: 2024,
          fp: "FY",
          label: "FY 2024",
          form: "10-K",
          revenue: null,
          costOfRevenue: null,
          grossProfit: null,
          operatingIncome: null,
          netIncome: null,
          netMarginPct: null,
          totalDebt: null,
          cash: null,
          operatingCashFlow: null,
          capex: null,
          freeCashFlow: null,
          dilutedEps: 1.25,
        },
      ],
      [{ actual: 0.28, estimate: 0.25, period: "2024-09-30", quarter: 3, year: 2024 }],
    );
    assert.equal(annual[0]!.actual, 1.25);
    assert.equal(annual[0]!.estimate, null);
  });
});

describe("XBRL SQLite cache", () => {
  it("reads and writes a CIK-keyed row without scanning the table", () => {
    const db = new Database(":memory:");
    ensureSecXbrlSchema(db);
    const payload = parseCompanyFactsFinancials(
      factsPayload({
        Revenues: concept({
          USD: [duration("2024-01-01", "2024-12-31", 10, { form: "10-K", fp: "FY", fy: 2024 })],
        }),
      }),
    );
    writeXbrlCache(db, {
      cik: "0001321655",
      symbol: "PLTR",
      payload,
      fetchedAt: "2026-12-01T00:00:00.000Z",
      expiresAt: "2026-12-02T00:00:00.000Z",
    });
    const byCik = readXbrlCacheByCik(db, "0001321655");
    const bySymbol = readXbrlCacheBySymbol(db, "PLTR");
    assert.equal(byCik?.payload.annual[0]?.revenue, 10);
    assert.equal(bySymbol?.cik, "0001321655");
    assert.equal(cacheFreshness(byCik!, Date.parse("2026-12-01T12:00:00.000Z")), "fresh");
    assert.equal(cacheFreshness(byCik!, Date.parse("2026-12-03T00:00:00.000Z")), "stale");
    db.close();
  });
});
