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

  it("keeps a recent daily series and reports its own data time, not the push clock", () => {
    const dataAsOf = new Date(NOW - 2 * 60 * 60 * 1000).toISOString();
    const pushedAt = new Date(NOW - 6 * 60_000).toISOString();
    const choice = chooseCandleSource({
      interval: "1d",
      now: NOW,
      pushedAt,
      bridge: {
        asOf: dataAsOf,
        bars: [{ time: "2026-12-09", open: 1, high: 2, low: 1, close: 2, volume: 10 }],
      },
      yahoo: null,
    });
    assert.equal(choice.source, "bridge");
    assert.equal(choice.fetchYahoo, false);
    assert.equal(choice.asOf, dataAsOf);
    assert.notEqual(choice.asOf, pushedAt);
  });

  it("does not let a fresh push hide a stale intraday series", () => {
    const choice = chooseCandleSource({
      interval: "5m",
      now: NOW,
      pushedAt: new Date(NOW).toISOString(),
      bridge: {
        asOf: new Date(NOW - 10 * 24 * 60 * 60 * 1000).toISOString(),
        bars: [{ time: 1, open: 1, high: 1, low: 1, close: 132.26, volume: 1 }],
      },
      yahoo: null,
    });
    assert.equal(choice.fetchYahoo, true);
    assert.equal(choice.source, "miss");
  });

  it("asks Yahoo when the push itself is older than the daily window", () => {
    const old = new Date(NOW - 10 * 24 * 60 * 60 * 1000).toISOString();
    const choice = chooseCandleSource({
      interval: "1d",
      now: NOW,
      pushedAt: old,
      bridge: { asOf: old, bars: [{ time: "2026-11-01", open: 1, high: 1, low: 1, close: 1, volume: 1 }] },
      yahoo: null,
    });
    assert.equal(choice.fetchYahoo, true);
    assert.equal(choice.source, "miss");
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

  it("drops an off-grid intraday quote and keeps a zero-volume extended bar", () => {
    const extended = Date.parse("2026-12-16T13:00:00.000Z") / 1000;
    const half = Date.parse("2026-12-16T15:30:00.000Z") / 1000;
    const hour = Date.parse("2026-12-16T22:00:00.000Z") / 1000;
    const quote = Date.parse("2026-12-16T22:24:09.000Z") / 1000;
    const hourly = candlesFromYahooChart(
      {
        chart: {
          result: [
            {
              timestamp: [extended, half, hour, quote],
              indicators: {
                quote: [
                  {
                    open: [140, 142, 147.5, 150.21],
                    high: [141, 148, 149, 150.21],
                    low: [139, 141, 147, 150.21],
                    close: [140, 147, 148.2, 150.21],
                    volume: [0, 1000, 10, 0],
                  },
                ],
              },
            },
          ],
        },
      },
      "60m",
    );
    assert.deepEqual(
      hourly.map((bar) => bar.time),
      [extended, half, hour],
    );
    assert.equal(hourly[0]!.volume, 0);

    const five = Date.parse("2026-12-16T15:35:00.000Z") / 1000;
    const fiveQuote = Date.parse("2026-12-16T15:37:12.000Z") / 1000;
    const minutes = candlesFromYahooChart(
      {
        chart: {
          result: [
            {
              timestamp: [five, fiveQuote],
              indicators: { quote: [{ open: [1, 1], high: [1, 1], low: [1, 1], close: [1, 1], volume: [0, 4] }] },
            },
          ],
        },
      },
      "5m",
    );
    assert.deepEqual(
      minutes.map((bar) => bar.time),
      [five],
    );
    assert.equal(minutes[0]!.volume, 0);
  });
});
