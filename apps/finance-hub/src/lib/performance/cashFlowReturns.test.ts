import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  cashFlowAdjustedPortfolioPct,
  computeMoneyWeightedReturnPct,
  computeTimeWeightedReturnPct,
} from "./cashFlowReturns";

describe("cash-flow-adjusted TWR and MWR", () => {
  it("does not treat a deposit as investment alpha", () => {
    const values = [
      { date: "2026-01-02", value: 100 },
      { date: "2026-01-03", value: 150 },
    ];
    const raw = ((150 / 100) - 1) * 100;
    const twr = computeTimeWeightedReturnPct(values, [{ date: "2026-01-03", amount: 50 }]);
    assert.equal(raw, 50);
    assert.ok(twr != null);
    assert.ok(Math.abs(twr) < 1e-9);
  });

  it("does not treat a withdrawal as a loss", () => {
    const values = [
      { date: "2026-01-02", value: 200 },
      { date: "2026-01-03", value: 150 },
    ];
    const twr = computeTimeWeightedReturnPct(values, [{ date: "2026-01-03", amount: -50 }]);
    assert.ok(twr != null);
    assert.ok(Math.abs(twr) < 1e-9);
  });

  it("still records a market gain that happens on the same day as a deposit", () => {
    const values = [
      { date: "2026-01-02", value: 100 },
      { date: "2026-01-03", value: 160 },
    ];
    const twr = computeTimeWeightedReturnPct(values, [{ date: "2026-01-03", amount: 50 }]);
    assert.ok(twr != null);
    assert.ok(Math.abs(twr - 10) < 1e-9);
  });

  it("builds a cash-flow-adjusted percent path that ignores the deposit jump", () => {
    const path = cashFlowAdjustedPortfolioPct(
      [
        { date: "2026-01-02", value: 100 },
        { date: "2026-01-03", value: 150 },
        { date: "2026-01-06", value: 165 },
      ],
      [{ date: "2026-01-03", amount: 50 }],
    );
    assert.equal(path[0], 0);
    assert.ok(Math.abs(path[1]!) < 1e-9);
    assert.ok(Math.abs(path[2]! - 10) < 1e-9);
  });

  it("skips assignment-sized flows instead of compounding them into absurd TWR", () => {
    const values = [
      { date: "2026-05-26", value: 4_000_000 },
      { date: "2026-05-27", value: 3_980_000 },
      { date: "2026-06-04", value: 3_950_000 },
      { date: "2026-06-12", value: 3_970_000 },
    ];
    const flows = [
      { date: "2026-05-27", amount: -49_114_429.53 },
      { date: "2026-06-04", amount: -50_886_924 },
      { date: "2026-06-12", amount: 65_900_192 },
    ];
    const twr = computeTimeWeightedReturnPct(values, flows);
    assert.ok(twr != null);
    assert.ok(Math.abs(twr!) < 50);
    const raw = ((3_970_000 / 4_000_000) - 1) * 100;
    assert.ok(Math.abs(twr! - raw) < 1e-6);
    const path = cashFlowAdjustedPortfolioPct(values, flows);
    assert.ok(path.every((pct) => Number.isFinite(pct) && Math.abs(pct) < 50));
  });

  it("computes a money-weighted return for a deposit mid-window", () => {
    const mwr = computeMoneyWeightedReturnPct(
      [
        { date: "2026-01-01", value: 100 },
        { date: "2026-07-01", value: 160 },
      ],
      [{ date: "2026-04-01", amount: 50 }],
    );
    assert.ok(mwr != null && Number.isFinite(mwr));
  });
});
