import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readCandlesRequest } from "@/app/api/charts/candles/route";
import { addBusinessDays } from "@/lib/charts/bars";
import { PICKER_INTERVALS, resolveChartInterval } from "@/lib/charts/intervals";
import { DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";
import { buildChartModel, candlesFitInterval, seriesProblems } from "@/lib/charts/model";
import type { ChartCandle, ChartInterval, ChartQuoteMeta } from "@/lib/charts/types";

const META: ChartQuoteMeta = {
  name: "Tesla, Inc.",
  exchange: "NASDAQ",
  currency: "USD",
  marketState: null,
  previousClose: null,
  postMarket: null,
  preMarket: null,
  timezone: "America/New_York",
};

function fixture(interval: ChartInterval): ChartCandle[] {
  if (interval === "5m" || interval === "15m" || interval === "60m") {
    const step = interval === "5m" ? 300 : interval === "15m" ? 900 : 3600;
    const start = Date.UTC(2026, 10, 25, 14, 30) / 1000;
    return Array.from({ length: 40 }, (_, i) => ({
      time: start + i * step,
      open: 100 + i,
      high: 110 + i,
      low: 90 + i,
      close: 105 + i,
      volume: 1000 + i,
    }));
  }
  return Array.from({ length: 80 }, (_, i) => ({
    time: addBusinessDays("2024-01-02", i * (interval === "1mo" ? 21 : interval === "1wk" ? 5 : 1)),
    open: 100 + i,
    high: 120 + (i % 5),
    low: 80 + (i % 3),
    close: 110 + (i % 7),
    volume: 5000,
  }));
}

describe("picker timeframes through the candles route", () => {
  for (const picker of PICKER_INTERVALS) {
    it(`loads ${picker.label} (${picker.id}) and builds a series`, async () => {
      const response = await readCandlesRequest(
        new Request(`http://localhost/api/charts/candles?symbol=TSLA&interval=${encodeURIComponent(picker.id)}`),
        async (symbol, interval) => ({
          symbol,
          interval,
          candles: fixture(interval),
          meta: META,
          fromCache: true,
        }),
      );
      assert.equal(response.status, 200);
      const body = (await response.json()) as { ok: boolean; interval: ChartInterval; candles: ChartCandle[] };
      assert.equal(body.ok, true);
      assert.equal(body.interval, picker.id);
      assert.equal(candlesFitInterval(body.candles, body.interval), true);
      const model = buildChartModel(body.candles, body.interval, DEFAULT_INDICATORS, "2027-06-01");
      assert.deepEqual(seriesProblems(model, body.interval), []);
      assert.ok(model.candleData.length >= body.candles.length);
    });
  }

  it("maps 1H, 1D, 1W, and 1M onto picker intervals", async () => {
    const cases: Array<[string, ChartInterval]> = [
      ["1H", "60m"],
      ["1h", "60m"],
      ["1D", "1d"],
      ["1W", "1wk"],
      ["1M", "1mo"],
    ];
    for (const [raw, expected] of cases) {
      assert.equal(resolveChartInterval(raw), expected);
      const response = await readCandlesRequest(
        new Request(`http://localhost/api/charts/candles?symbol=TSLA&interval=${encodeURIComponent(raw)}`),
        async (symbol, interval) => ({ symbol, interval, candles: fixture(interval), meta: META, fromCache: true }),
      );
      assert.equal(response.status, 200);
      const body = (await response.json()) as { interval: ChartInterval; candles: ChartCandle[] };
      const model = buildChartModel(body.candles, body.interval, DEFAULT_INDICATORS, null);
      assert.deepEqual(seriesProblems(model, body.interval), []);
    }
  });

  it("rejects 1m, 30m, and 4h without loading candles", async () => {
    for (const raw of ["1m", "30m", "4h", "1m"]) {
      let loaded = false;
      const response = await readCandlesRequest(
        new Request(`http://localhost/api/charts/candles?symbol=TSLA&interval=${raw}`),
        async () => {
          loaded = true;
          throw new Error("should not load");
        },
      );
      assert.equal(response.status, 400);
      const body = (await response.json()) as { error: string };
      assert.equal(body.error, "Invalid interval");
      assert.equal(loaded, false);
    }
  });

  it("does not throw when daily bars are still on screen and the interval becomes intraday", () => {
    const daily = fixture("1d");
    for (const interval of ["5m", "15m", "60m", "1wk", "1mo"] as const) {
      const model = buildChartModel(daily, interval, DEFAULT_INDICATORS, "2027-06-01");
      assert.equal(
        model.times.some((time) => typeof time === "number" && !Number.isFinite(time)),
        false,
      );
    }
    assert.equal(candlesFitInterval(daily, "5m"), false);
    assert.equal(candlesFitInterval(daily, "1d"), true);
  });
});
