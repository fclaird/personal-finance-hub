import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isoDate, makeOptionChain, type ChainDraft, type DraftContract, type OptionChain } from "@/lib/optionChain/chain";
import { createLab, editLab, evaluateLab, type LabEdit, type LabEvaluation, type PricedStructure } from "@/lib/strategyLab/lab";
import {
  dollarEdgeVsStock,
  formatStockEdge,
  hundredShareStockPnl,
  optionsOnlyBenchmarkCapital,
  plottedStockPnl,
  stockBenchmarkView,
  straightStockCapital,
  straightStockPnl,
} from "@/lib/strategyLab/stockBenchmark";

const EXPIRY = "2027-06-18";
const TRADE = "2026-10-09";

function chainFrom(contracts: DraftContract[], spot = 100, symbol = "NOW"): OptionChain {
  const body: ChainDraft = {
    symbol,
    spot,
    tradeDate: TRADE,
    quoteTime: null,
    source: "cboe",
    delayed: true,
    dividendYieldHint: 0,
    contracts,
    fetchedAt: "2026-10-09T15:00:00.000Z",
    servedFrom: "network",
    fallbackFrom: null,
  };
  const built = makeOptionChain(body);
  if (!built.ok) throw new Error(built.error);
  return built.chain;
}

function callChain(spot = 100): OptionChain {
  return chainFrom(
    [
      { expiry: EXPIRY, right: "C", strike: 100, bid: 9, ask: 11, feedIv: 0.3, multiplier: 100, root: null },
      { expiry: EXPIRY, right: "P", strike: 100, bid: 8, ask: 10, feedIv: 0.3, multiplier: 100, root: null },
      { expiry: EXPIRY, right: "C", strike: 90, bid: 14, ask: 16, feedIv: 0.3, multiplier: 100, root: null },
      { expiry: EXPIRY, right: "C", strike: 110, bid: 3, ask: 3.4, feedIv: 0.3, multiplier: 100, root: null },
    ],
    spot,
  );
}

function priced(ev: LabEvaluation, label?: string): PricedStructure {
  const row = label ? ev.structures.find((item) => item.spec.label === label) : ev.structures[0];
  assert.ok(row && row.status === "priced");
  if (!row || row.status !== "priced") throw new Error("unreachable");
  return row;
}

function investedOf(row: PricedStructure): number {
  assert.notEqual(row.sizing.status, "needsCapitalOverride");
  if (row.sizing.status === "needsCapitalOverride") throw new Error("unreachable");
  return row.sizing.invested;
}

function evaluate(chain: OptionChain, edits: readonly LabEdit[]): LabEvaluation {
  return evaluateLab(editLab(createLab(chain), edits, chain), chain);
}

function stockPnlAt(ev: LabEvaluation, spot: number): number {
  const series = ev.stock[0];
  assert.ok(series);
  const point = series.points.find((item) => Math.abs(item.spot - spot) < 1e-6) ?? series.points[0];
  assert.ok(point);
  if (Math.abs(point.spot - spot) < 1e-6) return point.pnl;
  return straightStockPnl(spot, ev.spot, ev.stockCapital);
}

describe("straight-stock benchmark capital", () => {
  it("sizes equalCapital stock to the typed dollars", () => {
    const chain = callChain();
    const ev = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "equalCapital", capital: 10_000, units: "fractional" } },
      {
        kind: "addStructure",
        label: "Call",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
      },
    ]);
    assert.equal(ev.stockCapital, 10_000);
    assert.equal(straightStockCapital(ev), 10_000);
    const up = ev.spot * 1.1;
    assert.ok(Math.abs(stockPnlAt(ev, ev.spot) - 0) < 1e-6);
    assert.ok(Math.abs(straightStockPnl(up, ev.spot, ev.stockCapital) - 1_000) < 1e-6);
    const view = stockBenchmarkView(ev, { basis: "capital" });
    assert.equal(view.capital, 10_000);
    assert.ok(Math.abs(view.shares - 100) < 1e-9);
    assert.match(view.label, /^100% stock \(\$10,000 · 100 sh\)$/);
  });

  it("sizes matchExpensive stock to the matched package capital", () => {
    const chain = callChain(450);
    const ev = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "matchExpensive" } },
      {
        kind: "addStructure",
        label: "Spread",
        expiry: isoDate(EXPIRY),
        request: { template: "callDebitSpread", long: { by: "strike", strike: 90 }, short: { by: "strike", strike: 110 } },
        entry: { kind: "limit", netPerShare: 10 },
      },
      {
        kind: "addStructure",
        label: "Call",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
        entry: { kind: "limit", netPerShare: 50 },
      },
    ]);
    assert.equal(ev.match?.capital, 5_000);
    assert.equal(ev.stockCapital, 5_000);
    assert.notEqual(ev.stockCapital, chain.spot * 100);
    const up = chain.spot * 1.1;
    assert.ok(Math.abs(straightStockPnl(up, ev.spot, ev.stockCapital) - 500) < 1e-6);
  });

  it("sizes perPackage options-only stock to the structure debit, not 100 shares", () => {
    const chain = callChain();
    const ev = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "perPackage" } },
      {
        kind: "addStructure",
        label: "Call",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
        entry: { kind: "limit", netPerShare: 10 },
      },
    ]);
    const row = priced(ev, "Call");
    assert.equal(row.debit, 1_000);
    assert.equal(investedOf(row), 1_000);
    assert.equal(ev.stockCapital, 1_000);
    assert.notEqual(ev.stockCapital, chain.spot * 100);
    const up = 110;
    assert.ok(Math.abs(straightStockPnl(up, ev.spot, ev.stockCapital) - 100) < 1e-6);
    assert.ok(Math.abs(straightStockPnl(up, ev.spot, chain.spot * 100) - 1_000) < 1e-6);
  });

  it("sizes perPackage mixed shares and options to the deployed package dollars", () => {
    const chain = callChain();
    const ev = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "perPackage" } },
      {
        kind: "addStructure",
        label: "Covered",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
        entry: { kind: "limit", netPerShare: 10 },
      },
      { kind: "setStock", id: "s1", stock: { shares: 400, averagePrice: 80 } },
    ]);
    const row = priced(ev, "Covered");
    assert.equal(row.debit, 33_000);
    assert.equal(investedOf(row), 33_000);
    assert.equal(ev.stockCapital, 33_000);
    assert.notEqual(ev.stockCapital, chain.spot * 100);
    const view = stockBenchmarkView(ev, { basis: "capital", focusStructureId: row.spec.id });
    assert.equal(view.capital, 33_000);
    assert.ok(Math.abs(view.shares - 330) < 1e-9);
  });

  it("sizes a From book covered call to the held deployed dollars", () => {
    const chain = chainFrom(
      [{ expiry: "2027-01-15", right: "C", strike: 25, bid: 1.8, ask: 2.2, feedIv: 0.4, multiplier: 100, root: null }],
      20,
      "PLTR",
    );
    const ev = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "perPackage" } },
      {
        kind: "importHeld",
        expiry: isoDate("2027-01-15"),
        label: "Covered 2027-01-15",
        legs: [{ right: "C", strike: 25, ratio: -1 }],
        netPerShare: -2,
        stock: { shares: 100, averagePrice: 20 },
      },
    ]);
    const row = priced(ev, "Covered 2027-01-15");
    assert.equal(row.debit, 1_800);
    assert.equal(investedOf(row), 1_800);
    assert.equal(ev.stockCapital, 1_800);
    assert.notEqual(ev.stockCapital, chain.spot * 100);
  });

  it("uses the focused structure in perPackage when several packages are on the chart", () => {
    const chain = callChain();
    const ev = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "perPackage" } },
      {
        kind: "addStructure",
        label: "Call",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
        entry: { kind: "limit", netPerShare: 10 },
      },
      {
        kind: "addStructure",
        label: "Spread",
        expiry: isoDate(EXPIRY),
        request: { template: "callDebitSpread", long: { by: "strike", strike: 90 }, short: { by: "strike", strike: 110 } },
        entry: { kind: "limit", netPerShare: 12 },
      },
    ]);
    const call = priced(ev, "Call");
    const spread = priced(ev, "Spread");
    assert.equal(investedOf(call), 1_000);
    assert.equal(investedOf(spread), 1_200);
    assert.equal(ev.stockCapital, 1_000);
    assert.equal(straightStockCapital(ev, spread.spec.id), 1_200);
    assert.equal(straightStockCapital(ev, call.spec.id), 1_000);
    assert.equal(straightStockCapital(ev, null), 1_000);
  });

  it("falls back to 100 shares only when no structure has deployed dollars", () => {
    const chain = callChain();
    const ev = evaluateLab(createLab(chain), chain);
    assert.equal(ev.structures.length, 0);
    assert.equal(ev.stockCapital, chain.spot * 100);
  });

  it("sizes options-only waterfall stock to the options capital", () => {
    const chain = callChain();
    const ev = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "perPackage" } },
      {
        kind: "addStructure",
        label: "Covered",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
        entry: { kind: "limit", netPerShare: 10 },
      },
      { kind: "setStock", id: "s1", stock: { shares: 400, averagePrice: 80 } },
    ]);
    const row = priced(ev, "Covered");
    assert.equal(optionsOnlyBenchmarkCapital(row, ev.spot), 1_000);
    const view = stockBenchmarkView(ev, { basis: "capital", focusStructureId: row.spec.id, optionsOnly: true });
    assert.equal(view.capital, 1_000);
    assert.equal(view.optionsOnly, true);
    assert.match(view.label, /options capital/);
    const total = stockBenchmarkView(ev, { basis: "capital", focusStructureId: row.spec.id, optionsOnly: false });
    assert.equal(total.capital, 33_000);
    assert.equal(total.optionsOnly, false);
  });
});

describe("dollar edge versus straight stock", () => {
  it("is zero at entry when both sides are flat, and signed away from spot", () => {
    const entry = 100;
    const capital = 10_000;
    const stockAtEntry = straightStockPnl(entry, entry, capital);
    assert.equal(stockAtEntry, 0);
    assert.equal(dollarEdgeVsStock(0, stockAtEntry), 0);
    assert.equal(formatStockEdge(0, false), "$0.00 vs stock");

    const stockUp = straightStockPnl(110, entry, capital);
    assert.equal(stockUp, 1_000);
    assert.equal(dollarEdgeVsStock(2_420, stockUp), 1_420);
    assert.equal(formatStockEdge(1_420, false), "+$1,420.00 vs stock");

    const stockDown = straightStockPnl(90, entry, capital);
    assert.equal(stockDown, -1_000);
    assert.equal(dollarEdgeVsStock(-1_850, stockDown), -850);
    assert.equal(formatStockEdge(-850, false), "-$850.00 vs stock");
  });

  it("keeps the 100 shares override independent of deployed dollars", () => {
    const chain = callChain();
    const ev = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "perPackage" } },
      {
        kind: "addStructure",
        label: "Call",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
        entry: { kind: "limit", netPerShare: 10 },
      },
    ]);
    assert.equal(ev.stockCapital, 1_000);
    const view = stockBenchmarkView(ev, { basis: "hundred" });
    assert.equal(view.basis, "hundred");
    assert.equal(view.shares, 100);
    assert.equal(view.capital, 10_000);
    assert.match(view.label, /^100 shares /);
    assert.equal(hundredShareStockPnl(110, ev.spot), 1_000);
    assert.equal(plottedStockPnl(110, ev, view), 1_000);
    const capitalView = stockBenchmarkView(ev, { basis: "capital" });
    assert.equal(plottedStockPnl(110, ev, capitalView), 100);
  });
});
