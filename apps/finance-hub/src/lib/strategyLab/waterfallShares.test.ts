import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { calendarDaysBetween, isoDate, makeOptionChain, type ChainDraft, type DraftContract, type OptionChain } from "@/lib/optionChain/chain";
import {
  hasSharesAndOptions,
  initialChartSelection,
  isStockOnlyStructure,
  projectOptionsOnlyPnl,
  projectOptionsOnlyPoints,
  selectDate,
  setChartMode,
  STOCK_ONLY_WATERFALL_NOTE,
  STOCK_PAYOFF_NAME,
  stockEntryCostOf,
  stockSharesOf,
  visibleCurves,
} from "@/lib/strategyLab/chartDisplay";
import { markAt } from "@/lib/strategyLab/internal/pricing";
import { createLab, editLab, evaluateLab, type LabEdit, type LabEvaluation, type PricedStructure } from "@/lib/strategyLab/lab";
import { MODEL_DIVIDEND_YIELD, MODEL_RATE } from "@/lib/strategyLab/modelAssumptions";

const EXPIRY = "2027-06-18";
const TRADE = "2026-10-09";

function chainFrom(contracts: DraftContract[], spot = 100): OptionChain {
  const body: ChainDraft = {
    symbol: "NOW",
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

function callChain(): OptionChain {
  return chainFrom([
    { expiry: EXPIRY, right: "C", strike: 100, bid: 9, ask: 11, feedIv: 0.3, multiplier: 100, root: null },
    { expiry: EXPIRY, right: "P", strike: 100, bid: 8, ask: 10, feedIv: 0.3, multiplier: 100, root: null },
  ]);
}

function priced(ev: LabEvaluation, label?: string): PricedStructure {
  const row = label ? ev.structures.find((item) => item.spec.label === label) : ev.structures[0];
  assert.ok(row && row.status === "priced");
  if (!row || row.status !== "priced") throw new Error("unreachable");
  return row;
}

function packagesOf(row: PricedStructure): number {
  assert.notEqual(row.sizing.status, "needsCapitalOverride");
  if (row.sizing.status === "needsCapitalOverride") throw new Error("unreachable");
  return row.sizing.packages;
}

function evaluate(chain: OptionChain, edits: readonly LabEdit[]): { lab: ReturnType<typeof createLab>; ev: LabEvaluation } {
  const lab = editLab(createLab(chain), edits, chain);
  return { lab, ev: evaluateLab(lab, chain) };
}

function assumptionsOf(lab: ReturnType<typeof createLab>) {
  return {
    rate: MODEL_RATE,
    dividendYield: MODEL_DIVIDEND_YIELD,
    ivSource: lab.assumptions.ivSource,
    volShift: lab.assumptions.volShift,
  };
}

describe("waterfall with shares", () => {
  it("keeps every pre-expiry curve when shares sit with an option, and marks stock at ratio times spot", () => {
    const chain = callChain();
    const { lab, ev } = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "perPackage" } },
      {
        kind: "addStructure",
        label: "Covered",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
      },
      { kind: "setStock", id: "s1", stock: { shares: 400, averagePrice: 80 } },
    ]);
    const row = priced(ev, "Covered");
    assert.equal(hasSharesAndOptions(row), true);
    assert.equal(isStockOnlyStructure(row), false);
    assert.equal(stockSharesOf(row.spec.legs), 400);
    assert.equal(
      ev.issues.some((issue) => issue.code === "iv-missing"),
      false,
    );
    const mine = ev.horizons.filter((horizon) => horizon.structureId == null || horizon.structureId === row.spec.id);
    assert.ok(mine.length > 2);
    assert.equal(row.curves.length, mine.length);
    const preExpiry = mine.filter((horizon) => calendarDaysBetween(horizon.date, row.spec.expiry) > 0);
    assert.ok(preExpiry.length > 1);
    const assumptions = assumptionsOf(lab);
    const optionLegs = row.legs.filter((leg) => leg.instrument !== "stock");
    const packages = packagesOf(row);
    assert.equal(packages, 1);
    for (const horizon of mine) {
      const curve = row.curves.find((item) => item.horizonId === horizon.id);
      assert.ok(curve);
      assert.ok(curve.points.length > 10);
      for (const point of curve.points) {
        const full = markAt(chain, row.spec.expiry, row.legs, assumptions, point.spot, horizon.date);
        const option = markAt(chain, row.spec.expiry, optionLegs, assumptions, point.spot, horizon.date);
        assert.ok(full != null && option != null);
        assert.ok(Math.abs(full - (option + 400 * point.spot)) < 1e-6);
        assert.ok(Math.abs(point.pnl - (full - row.debit) * packages) < 1e-6);
      }
    }
    const curves = visibleCurves(ev, initialChartSelection(ev));
    assert.equal(curves.length, mine.length);
    assert.equal(curves[curves.length - 1]?.name, "Expiry");
  });

  it("still drops pre-expiry curves when an option itself has no IV", () => {
    const chain = chainFrom([
      { expiry: EXPIRY, right: "C", strike: 50, bid: 0.01, ask: 0.02, feedIv: null, multiplier: 100, root: null },
    ]);
    const { ev } = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "perPackage" } },
      {
        kind: "addStructure",
        label: "Broken",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 50 } },
      },
      { kind: "setStock", id: "s1", stock: { shares: 100, averagePrice: 90 } },
    ]);
    const row = priced(ev, "Broken");
    assert.equal(row.legs.some((leg) => leg.instrument !== "stock" && leg.iv == null), true);
    assert.equal(
      ev.issues.some((issue) => issue.code === "iv-missing" && issue.structureId === row.spec.id),
      true,
    );
    const preExpiry = ev.horizons.filter((horizon) => calendarDaysBetween(horizon.date, row.spec.expiry) > 0);
    assert.ok(preExpiry.length > 0);
    for (const horizon of preExpiry) assert.equal(row.curves.some((curve) => curve.horizonId === horizon.id), false);
    const expiry = ev.horizons.find((horizon) => horizon.settlement);
    assert.ok(expiry);
    assert.equal(row.curves.some((curve) => curve.horizonId === expiry.id), true);
  });

  it("collapses a stock-only waterfall to one time-independent payoff", () => {
    const chain = callChain();
    const started = editLab(
      createLab(chain),
      {
        kind: "addStructure",
        label: "Shares",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
      },
      chain,
    );
    const id = started.structures[0]!.id;
    const lab = editLab(
      started,
      [
        { kind: "setBasis", basis: { kind: "perPackage" } },
        { kind: "setLeg", id, legIndex: 0, instrument: "stock", side: "long", quantity: 250 },
      ],
      chain,
    );
    const ev = evaluateLab(lab, chain);
    const row = priced(ev, "Shares");
    assert.equal(isStockOnlyStructure(row), true);
    assert.equal(hasSharesAndOptions(row), false);
    assert.equal(ev.issues.some((issue) => issue.code === "iv-missing"), false);
    assert.ok(row.curves.length > 2);
    const first = row.curves[0]!;
    for (const curve of row.curves) {
      assert.equal(curve.points.length, first.points.length);
      for (let index = 0; index < curve.points.length; index++) {
        assert.ok(Math.abs(curve.points[index]!.pnl - first.points[index]!.pnl) < 1e-6);
      }
    }
    const packages = packagesOf(row);
    assert.equal(packages, 1);
    assert.equal(row.debit, 25_000);
    for (const point of first.points) {
      assert.ok(Math.abs(point.pnl - (250 * point.spot - row.debit) * packages) < 1e-6);
    }
    const selection = initialChartSelection(ev);
    const curves = visibleCurves(ev, selection);
    assert.equal(curves.length, 1);
    assert.equal(curves[0]?.name, STOCK_PAYOFF_NAME);
    assert.equal(curves[0]?.name.includes("Expiry"), false);
    assert.notEqual(curves[0]?.color, "#f4f4f5");
    assert.equal(STOCK_ONLY_WATERFALL_NOTE, "Shares don't decay with time — showing single payoff line");
    const expiry = ev.horizons.find((horizon) => horizon.settlement);
    assert.ok(expiry);
    const single = visibleCurves(ev, selectDate(setChartMode(selection, "single"), expiry.id, ev.horizons));
    assert.equal(single.length, 1);
    assert.equal(single[0]?.name.includes("expiry"), false);
    assert.equal(single[0]?.name, "Shares");
  });

  it("projects options-only P&L without the stock spot value or the stock entry cost", () => {
    const chain = callChain();
    const { lab, ev } = evaluate(chain, [
      { kind: "setBasis", basis: { kind: "equalCapital", capital: 50_000, units: "fractional" } },
      {
        kind: "addStructure",
        label: "Covered",
        expiry: isoDate(EXPIRY),
        request: { template: "longCall", strike: { by: "strike", strike: 100 } },
      },
      { kind: "setStock", id: "s1", stock: { shares: 400, averagePrice: 80 } },
    ]);
    const row = priced(ev, "Covered");
    const packages = packagesOf(row);
    assert.ok(Math.abs(packages - 50_000 / row.debit) < 1e-9);
    assert.notEqual(packages, 1);
    const shares = stockSharesOf(row.spec.legs);
    const cost = stockEntryCostOf(row.spec.legs, ev.spot);
    assert.equal(shares, 400);
    assert.equal(cost, 32_000);
    assert.equal(row.debit - cost, 1_000);
    const assumptions = assumptionsOf(lab);
    const optionLegs = row.legs.filter((leg) => leg.instrument !== "stock");
    const before = row.curves.map((curve) => curve.points.map((point) => point.pnl));
    let totalSpan = 0;
    let optionSpan = 0;
    const projectedByHorizon: number[][] = [];
    for (const curve of row.curves) {
      const horizon = ev.horizons.find((item) => item.id === curve.horizonId);
      assert.ok(horizon);
      const projected = projectOptionsOnlyPoints(row, curve.points, ev.spot);
      projectedByHorizon.push(projected.map((point) => point.pnl));
      const pnls = projected.map((point) => point.pnl);
      const totals = curve.points.map((point) => point.pnl);
      totalSpan = Math.max(totalSpan, Math.max(...totals) - Math.min(...totals));
      optionSpan = Math.max(optionSpan, Math.max(...pnls) - Math.min(...pnls));
      for (let index = 0; index < curve.points.length; index++) {
        const point = curve.points[index]!;
        const option = markAt(chain, row.spec.expiry, optionLegs, assumptions, point.spot, horizon.date);
        assert.ok(option != null);
        const expected = (option - (row.debit - cost)) * packages;
        assert.ok(Math.abs(projected[index]!.pnl - expected) < 1e-4);
        assert.ok(Math.abs(point.pnl - projected[index]!.pnl - packages * (shares * point.spot - cost)) < 1e-6);
        assert.equal(projectOptionsOnlyPnl(row, point.spot, point.pnl, ev.spot), projected[index]!.pnl);
      }
    }
    assert.ok(optionSpan < totalSpan / 5);
    assert.ok(projectedByHorizon.length > 2);
    const today = projectedByHorizon[0]!;
    const later = projectedByHorizon[1]!;
    assert.ok(today.some((pnl, index) => Math.abs(pnl - later[index]!) > 1));
    for (let index = 0; index < today.length; index++) {
      const totalGap = before[1]![index]! - before[0]![index]!;
      assert.ok(Math.abs(later[index]! - today[index]! - totalGap) < 1e-6);
    }
    assert.deepEqual(
      row.curves.map((curve) => curve.points.map((point) => point.pnl)),
      before,
    );
    assert.equal(row.debit, 33_000);
  });

  it("uses a manual stock price as the entry cost the options-only view removes", () => {
    const chain = callChain();
    const started = editLab(
      createLab(chain),
      [
        { kind: "setBasis", basis: { kind: "perPackage" } },
        {
          kind: "addStructure",
          label: "Covered",
          expiry: isoDate(EXPIRY),
          request: { template: "longCall", strike: { by: "strike", strike: 100 } },
        },
        { kind: "setStock", id: "s1", stock: { shares: 100, averagePrice: 80 } },
      ],
      chain,
    );
    const spec = started.structures[0]!;
    const callIndex = spec.legs.findIndex((leg) => leg.instrument === "call");
    const stockIndex = spec.legs.findIndex((leg) => leg.instrument === "stock");
    const lab = editLab(
      started,
      [
        { kind: "setLegCost", id: spec.id, legIndex: callIndex, manualPrice: 7.25, manualDate: null },
        { kind: "setLegCost", id: spec.id, legIndex: stockIndex, manualPrice: 62.5, manualDate: null },
      ],
      chain,
    );
    const ev = evaluateLab(lab, chain);
    const row = priced(ev, "Covered");
    const cost = stockEntryCostOf(row.spec.legs, ev.spot);
    assert.equal(cost, 6_250);
    assert.equal(row.debit, 6_975);
    const horizon = ev.horizons[0]!;
    const curve = row.curves.find((item) => item.horizonId === horizon.id);
    assert.ok(curve);
    const optionLegs = row.legs.filter((leg) => leg.instrument !== "stock");
    const assumptions = assumptionsOf(lab);
    const projected = projectOptionsOnlyPoints(row, curve.points, ev.spot);
    for (let index = 0; index < curve.points.length; index++) {
      const point = curve.points[index]!;
      const option = markAt(chain, row.spec.expiry, optionLegs, assumptions, point.spot, horizon.date);
      assert.ok(option != null);
      assert.ok(Math.abs(projected[index]!.pnl - (option - 725)) < 1e-4);
    }
  });
});
