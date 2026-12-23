import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildMultiSecurityComparison,
  buildRangeComparison,
  firstAlignedDate,
  overlayAlphaPct,
  pctFromBaseline,
  symbolsForOverlays,
  overlayCatalog,
} from "@/lib/companyOverview/rangeBenchmarks";
import type { PriceBar } from "@/lib/companyOverview/rangeReturns";

function bars(rows: Array<[string, number]>): PriceBar[] {
  return rows.map(([date, close]) => ({ date, close }));
}

describe("range benchmark alignment", () => {
  const security = bars([
    ["2025-12-15", 100],
    ["2025-12-16", 102],
    ["2025-12-17", 104],
    ["2025-12-18", 103],
    ["2025-12-19", 110],
  ]);
  const spy = bars([
    ["2025-12-15", 50],
    ["2025-12-16", 51],
    ["2025-12-17", 52],
    ["2025-12-18", 51.5],
    ["2025-12-19", 53],
  ]);
  const late = bars([
    ["2025-12-17", 20],
    ["2025-12-18", 21],
    ["2025-12-19", 22],
  ]);

  it("starts at the first overlapping timestamp and never invents a missing close", () => {
    assert.equal(firstAlignedDate(security, { LATE: late }, ["LATE"]), "2025-12-17");
    const compared = buildRangeComparison({
      securityBars: security,
      range: "5D",
      overlayIds: ["custom:LATE"],
      seriesBySymbol: { LATE: late },
      asOf: "2025-12-19",
    });
    assert.equal(compared.alignedStart, "2025-12-17");
    assert.equal(compared.points[0]?.date, "2025-12-17");
    assert.equal(compared.points[0]?.securityPct, 0);
    assert.equal(compared.points[0]?.overlays["custom:LATE"], 0);
    assert.ok(compared.securityReturnPct != null);
    assert.equal(Number(compared.securityReturnPct!.toFixed(4)), Number((((110 / 104) - 1) * 100).toFixed(4)));
  });

  it("normalizes 1D and 5D windows to 0% at the first aligned print", () => {
    const oneDay = buildRangeComparison({
      securityBars: security,
      range: "1D",
      overlayIds: ["spy"],
      seriesBySymbol: { SPY: spy },
      asOf: "2025-12-19",
    });
    assert.equal(oneDay.points.length, 2);
    assert.equal(oneDay.points[0]?.securityPct, 0);
    assert.equal(oneDay.points[0]?.overlays.spy, 0);
    assert.ok(oneDay.overlayReturns.spy != null);
    assert.equal(Number(oneDay.overlayReturns.spy!.toFixed(4)), Number((((53 / 51.5) - 1) * 100).toFixed(4)));

    const fiveDay = buildRangeComparison({
      securityBars: security,
      range: "5D",
      overlayIds: ["spy"],
      seriesBySymbol: { SPY: spy },
      asOf: "2025-12-19",
    });
    assert.equal(fiveDay.points[0]?.date, "2025-12-15");
    assert.equal(fiveDay.points[0]?.securityPct, 0);
    assert.equal(Number(fiveDay.securityReturnPct!.toFixed(4)), Number((((110 / 100) - 1) * 100).toFixed(4)));
  });

  it("blends 60/40 from aligned SPY and AGG returns", () => {
    const agg = bars([
      ["2025-12-15", 10],
      ["2025-12-16", 10],
      ["2025-12-17", 10],
      ["2025-12-18", 10],
      ["2025-12-19", 10],
    ]);
    const compared = buildRangeComparison({
      securityBars: security,
      range: "5D",
      overlayIds: ["bal6040"],
      seriesBySymbol: { SPY: spy, AGG: agg },
      asOf: "2025-12-19",
    });
    assert.equal(compared.points[0]?.overlays.bal6040, 0);
    const spyRet = ((53 / 50) - 1) * 100;
    const expected = (0.6 * (1 + spyRet / 100) + 0.4 * 1 - 1) * 100;
    assert.ok(compared.overlayReturns.bal6040 != null);
    assert.equal(Number(compared.overlayReturns.bal6040!.toFixed(6)), Number(expected.toFixed(6)));
    assert.deepEqual(symbolsForOverlays(["bal6040"], overlayCatalog([])), ["SPY", "AGG"]);
  });

  it("computes alpha as security return minus benchmark return", () => {
    assert.equal(overlayAlphaPct(10, 6), 4);
    assert.equal(overlayAlphaPct(10, null), null);
    assert.ok(Math.abs((pctFromBaseline(110, 100) ?? NaN) - 10) < 1e-9);
    assert.equal(pctFromBaseline(110, null), null);
  });

  it("aligns multi-security compare rows on the primary calendar", () => {
    const nvda = bars([
      ["2025-12-16", 200],
      ["2025-12-17", 210],
      ["2025-12-18", 208],
      ["2025-12-19", 220],
    ]);
    const compared = buildMultiSecurityComparison({
      primary: "PLTR",
      symbols: ["PLTR", "NVDA"],
      seriesBySymbol: { PLTR: security, NVDA: nvda },
      range: "5D",
      asOf: "2025-12-19",
    });
    assert.equal(compared.alignedStart, "2025-12-16");
    assert.equal(compared.rows[0]?.returns.PLTR, 0);
    assert.equal(compared.rows[0]?.returns.NVDA, 0);
    assert.ok(compared.returns.NVDA != null);
    assert.equal(Number(compared.returns.NVDA!.toFixed(4)), Number((((220 / 200) - 1) * 100).toFixed(4)));
  });
});
