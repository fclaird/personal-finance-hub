import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sessionDate } from "@/lib/charts/bars";

import { chooseCandleSource } from "@/lib/phoneCharts/freshness";
import { YAHOO_CACHE_MS } from "@/lib/phoneCharts/protocol";
import { candlesFromYahooChart } from "@/lib/phoneCharts/yahoo";

const NOW = Date.parse("2026-12-09T15:00:00.000Z");

describe("phone candle source", () => {
  it("uses fresh Bridge candles and does not ask Yahoo", () => {
    const choice = chooseCandleSource({
      interval: "5m",
      now: NOW,
      bridge: { asOf: new Date(NOW - 60_000).toISOString(), bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }] },
      yahoo: { asOf: new Date(NOW).toISOString(), bars: [{ time: 2, open: 2, high: 2, low: 2, close: 2, volume: 2 }] },
    });
    assert.equal(choice.source, "bridge");
    assert.equal(choice.fetchYahoo, false);
    assert.equal(choice.bars[0]!.close, 1);
  });

  it("falls back to a fresh Yahoo cache when the Bridge series is stale", () => {
    const choice = chooseCandleSource({
      interval: "5m",
      now: NOW,
      bridge: { asOf: new Date(NOW - 20 * 60_000).toISOString(), bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }] },
      yahoo: { asOf: new Date(NOW - 30_000).toISOString(), bars: [{ time: 2, open: 2, high: 2, low: 2, close: 9, volume: 2 }] },
    });
    assert.equal(choice.source, "yahoo");
    assert.equal(choice.fetchYahoo, false);
    assert.equal(choice.bars[0]!.close, 9);
  });

  it("asks for Yahoo when the Bridge series is missing and the Yahoo cache is older than the window", () => {
    const missing = chooseCandleSource({ interval: "1d", now: NOW, bridge: null, yahoo: null });
    assert.equal(missing.source, "miss");
    assert.equal(missing.fetchYahoo, true);

    const staleCache = chooseCandleSource({
      interval: "60m",
      now: NOW,
      bridge: null,
      yahoo: { asOf: new Date(NOW - YAHOO_CACHE_MS - 1000).toISOString(), bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }] },
    });
    assert.equal(staleCache.fetchYahoo, true);
    assert.equal(staleCache.source, "miss");
  });

  it("reads Yahoo chart JSON onto the New York session date", () => {
    const ts = Date.UTC(2024, 0, 2, 14, 30) / 1000;
    const bars = candlesFromYahooChart(
      {
        chart: {
          result: [
            {
              timestamp: [ts],
              indicators: { quote: [{ open: [10], high: [12], low: [9], close: [11], volume: [100] }] },
            },
          ],
        },
      },
      "1d",
    );
    assert.equal(bars[0]!.time, sessionDate(ts));
    assert.equal(bars[0]!.time, "2024-01-02");
    assert.equal(bars[0]!.close, 11);
  });
});
