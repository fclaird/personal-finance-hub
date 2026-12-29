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
