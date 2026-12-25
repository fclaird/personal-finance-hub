import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import { downsamplePerfPoints, daySliceFromQuotes, sliceFromChartRows } from "@/lib/phoneCharts/performance";
import type { PhonePush } from "@/lib/phoneCharts/protocol";

function shell(): PhonePush {
  return {
    snapshot: {
      asOf: "2026-12-09T15:00:00.000Z",
      book: [{ symbol: "TSLA", bucket: ">15%", lines: [] }],
      watchlist: ["AMD"],
    },
    candles: {},
  };
}

const PERFORMANCE = {
  asOf: "2026-12-09T15:00:00.000Z",
  periods: {
    "1D": {
      returnPct: 0.42,
      spyReturnPct: 0.11,
      points: [
        { t: "2026-12-09T14:30:00.000Z", pct: 0, spyPct: 0 },
        { t: "2026-12-09T15:00:00.000Z", pct: 0.42, spyPct: 0.11 },
      ],
    },
    "1W": {
      returnPct: 1.8,
      spyReturnPct: 0.9,
      points: [
        { t: "2026-12-02T20:00:00.000Z", pct: 0, spyPct: 0 },
        { t: "2026-12-09T20:00:00.000Z", pct: 1.8, spyPct: 0.9 },
      ],
    },
  },
};

describe("phone performance protocol", () => {
  it("decodes a legacy bundle without performance", () => {
    const parsed = parsePhonePush(shell());
    assert.ok(parsed);
    assert.equal(parsed?.performance, undefined);
  });

  it("keeps optional performance percentages and drops a malformed block", () => {
    const parsed = parsePhonePush({ ...shell(), performance: PERFORMANCE });
    assert.equal(parsed?.performance?.periods["1D"]?.returnPct, 0.42);
    assert.equal(parsed?.performance?.periods["1W"]?.spyReturnPct, 0.9);
    const dropped = parsePhonePush({ ...shell(), performance: { asOf: "nope", periods: {} } });
    assert.ok(dropped);
    assert.equal(dropped?.performance, undefined);
  });

  it("never keeps dollar or account fields on a parsed performance push", () => {
    const parsed = parsePhonePush({
      ...shell(),
      performance: {
        ...PERFORMANCE,
        periods: {
          "1D": {
            ...PERFORMANCE.periods["1D"],
            raw_portfolio_value: 123456,
            points: [{ t: "2026-12-09T15:00:00.000Z", pct: 0.42, spyPct: 0.11, raw_portfolio_value: 99 }],
          },
        },
      },
    });
    const json = JSON.stringify(parsed);
    assert.equal(json.includes("raw_portfolio_value"), false);
    assert.equal(json.includes("account"), false);
    assert.equal(json.includes("quantity"), false);
    assert.equal(json.includes("123456"), false);
    assert.equal(parsePhonePush({ ...shell(), performance: { ...PERFORMANCE, quantity: 4 } }), null);
  });

  it("downsamples to the point cap and builds a quote-weighted day slice without dollars", () => {
    const points = Array.from({ length: 120 }, (_, index) => ({
      t: new Date(Date.parse("2026-01-01T20:00:00.000Z") + index * 86400000).toISOString(),
      pct: index,
    }));
    const sampled = downsamplePerfPoints(points, 80);
    assert.equal(sampled.length, 80);
    assert.equal(sampled[0]?.pct, 0);
    assert.equal(sampled[sampled.length - 1]?.pct, 119);

    const day = daySliceFromQuotes({
      asOf: "2026-12-09T15:00:00.000Z",
      exposure: [
        { symbol: "TSLA", marketValue: 8000 },
        { symbol: "AMD", marketValue: 2000 },
      ],
      quotes: {
        TSLA: {
          mark: 110,
          last: 110,
          close: 100,
          change: 10,
          changePercent: 0.1,
          extendedPrice: null,
          updatedAt: "2026-12-09T15:00:00.000Z",
        },
        AMD: {
          mark: 95,
          last: 95,
          close: 100,
          change: -5,
          changePercent: -0.05,
          extendedPrice: null,
          updatedAt: "2026-12-09T15:00:00.000Z",
        },
        SPY: {
          mark: 501,
          last: 501,
          close: 500,
          change: 1,
          changePercent: 0.002,
          extendedPrice: null,
          updatedAt: "2026-12-09T15:00:00.000Z",
        },
      },
      spyQuotes: {
        mark: 501,
        last: 501,
        close: 500,
        change: 1,
        changePercent: 0.002,
        extendedPrice: null,
        updatedAt: "2026-12-09T15:00:00.000Z",
      },
    });
    assert.ok(day);
    assert.equal(JSON.stringify(day).includes("8000"), false);
    assert.ok((day?.returnPct ?? 0) > 0);
    assert.equal(day?.spyReturnPct, 0.2);

    const sliced = sliceFromChartRows([
      {
        date: "2026-12-01",
        x_ms: Date.parse("2026-12-01T20:00:00.000Z"),
        seq_index: 0,
        portfolio: 0,
        spy: 0,
        qqq: 0,
        raw_portfolio_value: 100000,
        spy_close: 500,
        qqq_close: 400,
      },
      {
        date: "2026-12-09",
        x_ms: Date.parse("2026-12-09T20:00:00.000Z"),
        seq_index: 1,
        portfolio: 2.5,
        spy: 1.1,
        qqq: 1.4,
        raw_portfolio_value: 102500,
        spy_close: 505,
        qqq_close: 406,
      },
    ]);
    assert.equal(sliced?.returnPct, 2.5);
    assert.equal(JSON.stringify(sliced).includes("100000"), false);
    assert.equal(JSON.stringify(sliced).includes("raw_portfolio_value"), false);
  });
});
