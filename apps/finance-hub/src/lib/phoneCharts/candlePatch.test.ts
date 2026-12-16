import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { zonedUtcSeconds } from "@/lib/charts/bars";
import type { ChartCandle } from "@/lib/charts/types";
import { barsForPhoneInterval } from "@/lib/phoneCharts/candles";
import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import type { PhoneInterval, PhoneQuote } from "@/lib/phoneCharts/protocol";
import { phoneQuoteFromSchwabEntry } from "@/lib/phoneCharts/quotes";
import { candlePatchPrice, candlePatchTimeMs, patchLastCandle } from "@/lib/phoneCharts/readout";

function at(year: number, month: number, day: number, hour: number, minute: number, second = 0): number {
  return zonedUtcSeconds(year, month, day, hour, minute) * 1000 + second * 1000;
}

function candle(time: number | string, open: number, high: number, low: number, close: number): ChartCandle {
  return { time, open, high, low, close, volume: 10 };
}

const FIVE_OPEN = at(2026, 12, 16, 17, 45);
const HOUR_OPEN = at(2026, 12, 16, 17, 0);
const NOW = at(2026, 12, 16, 17, 49);

function fiveBar(): ChartCandle {
  return candle(FIVE_OPEN / 1000, 147.1544, 147.3, 147.15, 147.15);
}

function hourBar(): ChartCandle {
  return candle(HOUR_OPEN / 1000, 147.3997, 147.55, 147.0871, 147.4);
}

function quote(partial: Partial<PhoneQuote> = {}): PhoneQuote {
  return {
    mark: 147.2,
    last: 147.09,
    close: 149.25,
    change: -2.05,
    changePercent: -0.0137,
    extendedPrice: 150.21,
    updatedAt: new Date(NOW).toISOString(),
    ...partial,
  };
}

function patched(bar: ChartCandle, interval: PhoneInterval, price: number, timeMs: number | null, now = NOW): ChartCandle {
  return patchLastCandle([bar], price, interval, now, timeMs).at(-1)!;
}

describe("live quote merge", () => {
  it("leaves the last 5m and 60m bars alone when the extended print is from before them", () => {
    const stale = at(2026, 12, 16, 16, 12);
    const five = patched(fiveBar(), "5m", 150.21, stale);
    const hour = patched(hourBar(), "60m", 150.21, stale);
    assert.equal(five.high, 147.3);
    assert.equal(five.low, 147.15);
    assert.equal(five.close, 147.15);
    assert.equal(five.open, 147.1544);
    assert.equal(hour.high, 147.55);
    assert.equal(hour.low, 147.0871);
    assert.equal(hour.close, 147.4);
    assert.equal(hour.open, 147.3997);
  });

  it("leaves a bar alone when the print falls outside that bar's interval", () => {
    const beforeFive = at(2026, 12, 16, 17, 40);
    const five = patched(fiveBar(), "5m", 150.21, beforeFive);
    assert.equal(five.close, 147.15);
    assert.equal(five.high, 147.3);

    const afterHour = at(2026, 12, 16, 18, 0);
    const hour = patched(hourBar(), "60m", 147.8, afterHour);
    assert.equal(hour.close, 147.4);
    assert.equal(hour.high, 147.55);
  });

  it("updates close, high, and low when the print is inside the bar and newer than its open", () => {
    const fresh = at(2026, 12, 16, 17, 47);
    const five = patched(fiveBar(), "5m", 147.05, fresh);
    assert.equal(five.open, 147.1544);
    assert.equal(five.close, 147.05);
    assert.equal(five.low, 147.05);
    assert.equal(five.high, 147.3);

    const higher = patched(fiveBar(), "5m", 147.8, fresh);
    assert.equal(higher.close, 147.8);
    assert.equal(higher.high, 147.8);
    assert.equal(higher.low, 147.15);

    const hour = patched(hourBar(), "60m", 147.8, fresh);
    assert.equal(hour.close, 147.8);
    assert.equal(hour.high, 147.8);
    assert.equal(hour.low, 147.0871);
  });

  it("does not treat the bar open or the next open as a new print", () => {
    assert.equal(patched(fiveBar(), "5m", 150.21, FIVE_OPEN).close, 147.15);
    assert.equal(patched(fiveBar(), "5m", 147.8, FIVE_OPEN + 1).close, 147.8);
    assert.equal(patched(fiveBar(), "5m", 150.21, FIVE_OPEN + 5 * 60 * 1000).close, 147.15);
    assert.equal(patched(fiveBar(), "5m", 147.8, FIVE_OPEN + 5 * 60 * 1000 - 1).close, 147.8);
  });

  it("leaves the bar alone when the chosen price has no timestamp", () => {
    const row = quote({ extendedPriceTime: null, priceTime: null });
    assert.equal(candlePatchTimeMs(row, new Date(NOW)), null);
    assert.equal(candlePatchPrice(row, new Date(NOW)), 150.21);
    const five = patched(fiveBar(), "5m", 150.21, candlePatchTimeMs(row, new Date(NOW)));
    assert.equal(five.close, 147.15);
    assert.equal(five.high, 147.3);
    const hour = patched(hourBar(), "60m", 150.21, null);
    assert.equal(hour.close, 147.4);
  });

  it("ends the 15:30 regular hour at 16:00 and keeps every other 60m bar an hour long", () => {
    const winterOpen = at(2026, 12, 16, 15, 30);
    const winter = candle(winterOpen / 1000, 148, 149, 147.5, 148.4);
    const winterNow = at(2026, 12, 16, 16, 10);
    assert.equal(patched(winter, "60m", 149.4, at(2026, 12, 16, 15, 50), winterNow).close, 149.4);
    assert.equal(patched(winter, "60m", 150.21, at(2026, 12, 16, 16, 5), winterNow).close, 148.4);

    const summerOpen = at(2026, 7, 13, 15, 30);
    const summer = candle(summerOpen / 1000, 148, 149, 147.5, 148.4);
    const summerNow = at(2026, 7, 13, 16, 10);
    assert.equal(patched(summer, "60m", 149.4, at(2026, 7, 13, 15, 50), summerNow).close, 149.4);
    assert.equal(patched(summer, "60m", 150.21, at(2026, 7, 13, 16, 5), summerNow).close, 148.4);

    const midOpen = at(2026, 12, 16, 10, 30);
    const mid = candle(midOpen / 1000, 140, 141, 139, 140.5);
    const midNow = at(2026, 12, 16, 11, 25);
    assert.equal(patched(mid, "60m", 142, at(2026, 12, 16, 11, 20), midNow).close, 142);

    const extendedOpen = at(2026, 12, 16, 16, 0);
    const extended = candle(extendedOpen / 1000, 147, 148, 146.5, 147.2);
    const extendedNow = at(2026, 12, 16, 16, 40);
    assert.equal(patched(extended, "60m", 147.6, at(2026, 12, 16, 16, 30), extendedNow).close, 147.6);
    assert.equal(patched(extended, "60m", 150.21, at(2026, 12, 16, 17, 0), extendedNow).close, 147.2);
  });

  it("still drops an off-grid quote point, and a stale clock does not stretch the real bar", () => {
    const stray = at(2026, 12, 16, 17, 49, 7) / 1000;
    const stored = [fiveBar(), candle(stray, 150.21, 150.21, 150.21, 150.21)];
    const view = barsForPhoneInterval(stored, "5m", 150.21, NOW, at(2026, 12, 16, 16, 12));
    assert.deepEqual(
      view.map((row) => row.time),
      [FIVE_OPEN / 1000],
    );
    assert.equal(view[0]!.high, 147.3);
    assert.equal(view[0]!.close, 147.15);

    const fresh = barsForPhoneInterval(stored, "5m", 147.8, NOW, at(2026, 12, 16, 17, 47));
    assert.equal(fresh.at(-1)!.close, 147.8);
    assert.equal(fresh.at(-1)!.high, 147.8);
    assert.equal(fresh.at(-1)!.low, 147.15);
  });
});

describe("daily weekly and monthly live prints", () => {
  const daily = candle("2026-12-16", 149, 149.4, 146.8, 147.2);
  const week = candle("2026-12-14", 140, 150, 138, 147.2);
  const month = candle("2026-12-01", 130, 155, 128, 147.2);

  it("updates the current period when the print falls inside it", () => {
    const fresh = at(2026, 12, 16, 17, 47);
    assert.equal(patched(daily, "1d", 147.6, fresh).close, 147.6);
    assert.equal(patched(daily, "1d", 147.6, fresh).high, 149.4);
    assert.equal(patched(week, "1wk", 147.6, fresh).close, 147.6);
    assert.equal(patched(month, "1mo", 146.2, fresh).close, 146.2);
    assert.equal(patched(month, "1mo", 146.2, fresh).low, 128);
  });

  it("leaves the period alone when the print is outside it or has no clock", () => {
    const yesterday = at(2026, 12, 15, 17, 0);
    assert.equal(patched(daily, "1d", 150.21, yesterday).close, 147.2);
    assert.equal(patched(daily, "1d", 150.21, null).close, 147.2);
    assert.equal(patched(week, "1wk", 150.21, at(2026, 12, 13, 12, 0)).close, 147.2);
    assert.equal(patched(week, "1wk", 150.21, null).high, 150);
    assert.equal(patched(month, "1mo", 150.21, at(2026, 11, 30, 15, 0)).close, 147.2);
    assert.equal(patched(month, "1mo", 150.21, null).close, 147.2);
    assert.equal(patched(daily, "1d", 147.9, at(2026, 12, 16, 8, 0)).close, 147.9);
  });
});

describe("Schwab price clocks", () => {
  const tradeMs = at(2026, 12, 16, 16, 12);
  const quoteMs = at(2026, 12, 16, 17, 47);
  const regularMs = at(2026, 12, 16, 16, 0);

  function entry(extended: Record<string, unknown>, quoteLayer: Record<string, unknown> = {}): unknown {
    return {
      quote: {
        lastPrice: 147.09,
        mark: 147.2,
        closePrice: 149.25,
        tradeTime: quoteMs,
        quoteTime: quoteMs,
        ...quoteLayer,
      },
      regular: { regularMarketLastPrice: 147.09, regularMarketTradeTime: regularMs },
      extended: { lastPrice: 150.21, mark: 150.2, tradeTime: tradeMs, quoteTime: tradeMs, ...extended },
    };
  }

  it("uses extended.tradeTime for the extended last, not the regular or quote clocks", () => {
    const row = phoneQuoteFromSchwabEntry(entry({}), "2026-12-16T22:49:00.000Z");
    assert.equal(row.extendedPrice, 150.21);
    assert.equal(row.extendedPriceTime, new Date(tradeMs).toISOString());
    assert.notEqual(row.extendedPriceTime, new Date(regularMs).toISOString());
    const now = new Date(NOW);
    assert.equal(candlePatchPrice(row, now), 150.21);
    assert.equal(candlePatchTimeMs(row, now), tradeMs);
    assert.equal(patched(fiveBar(), "5m", candlePatchPrice(row, now)!, candlePatchTimeMs(row, now)).close, 147.15);
  });

  it("uses a fresh extended.tradeTime and ignores an older quote.tradeTime", () => {
    const row = phoneQuoteFromSchwabEntry(entry({ tradeTime: quoteMs }, { tradeTime: tradeMs, quoteTime: tradeMs }), "2026-12-16T22:49:00.000Z");
    const now = new Date(NOW);
    assert.equal(candlePatchTimeMs(row, now), quoteMs);
    const five = patched(fiveBar(), "5m", candlePatchPrice(row, now)!, candlePatchTimeMs(row, now));
    assert.equal(five.close, 150.21);
    assert.equal(five.high, 150.21);
    assert.equal(five.low, 147.15);
  });

  it("does not borrow extended.quoteTime when the extended last has no trade time", () => {
    const row = phoneQuoteFromSchwabEntry(
      entry({ tradeTime: undefined, quoteTime: quoteMs }),
      "2026-12-16T22:49:00.000Z",
    );
    assert.equal(row.extendedPrice, 150.21);
    assert.equal(row.extendedPriceTime ?? null, null);
    assert.equal(candlePatchTimeMs(row, new Date(NOW)), null);
  });

  it("uses extended.quoteTime when the extended price is the mark", () => {
    const row = phoneQuoteFromSchwabEntry(
      {
        quote: { lastPrice: 147.09, mark: 147.2, closePrice: 149.25, quoteTime: quoteMs, tradeTime: quoteMs },
        extended: { mark: 150.21, quoteTime: quoteMs, tradeTime: tradeMs },
      },
      "2026-12-16T22:49:00.000Z",
    );
    assert.equal(row.extendedPrice, 150.21);
    assert.equal(row.extendedPriceTime, new Date(quoteMs).toISOString());
  });

  it("uses quote.tradeTime when mark matches last, and quote.quoteTime when it does not", () => {
    const matched = phoneQuoteFromSchwabEntry(
      {
        quote: { lastPrice: 147.2, mark: 147.2, closePrice: 149.25, tradeTime: tradeMs, quoteTime: quoteMs },
      },
      "2026-12-16T22:49:00.000Z",
    );
    assert.equal(matched.priceTime, new Date(tradeMs).toISOString());
    assert.equal(matched.extendedPriceTime ?? null, null);

    const diverged = phoneQuoteFromSchwabEntry(
      {
        quote: { lastPrice: 147.09, mark: 147.2, closePrice: 149.25, tradeTime: tradeMs, quoteTime: quoteMs },
        extended: { lastPrice: 150.21, tradeTime: tradeMs },
      },
      "2026-12-16T22:49:00.000Z",
    );
    assert.equal(diverged.priceTime, new Date(quoteMs).toISOString());
    const session = new Date(at(2026, 12, 16, 11, 53));
    assert.equal(candlePatchPrice(diverged, session), 147.2);
    assert.equal(candlePatchTimeMs(diverged, session), quoteMs);
  });

  it("does not copy extended.tradeTime onto the regular price when quote.tradeTime is absent", () => {
    const row = phoneQuoteFromSchwabEntry(
      {
        quote: { lastPrice: 147.09, mark: 147.2, closePrice: 149.25 },
        extended: { lastPrice: 150.21, tradeTime: tradeMs },
      },
      "2026-12-16T22:49:00.000Z",
    );
    assert.equal(row.priceTime ?? null, null);
    assert.equal(row.extendedPriceTime, new Date(tradeMs).toISOString());
  });
});

describe("older phone bundles", () => {
  function body(quotes: Record<string, unknown>) {
    return {
      snapshot: {
        asOf: "2026-12-16T22:49:00.000Z",
        book: [{ symbol: "SPCX", bucket: ">15%", lines: [] }],
        watchlist: ["AMD"],
        quotes,
      },
      candles: {},
    };
  }

  it("parses a quote that has no price clocks", () => {
    const parsed = parsePhonePush(
      body({
        SPCX: {
          mark: 147.2,
          last: 147.09,
          close: 149.25,
          change: -2.05,
          changePercent: -0.0137,
          extendedPrice: 150.21,
          updatedAt: "2026-12-16T22:49:00.000Z",
        },
      }),
    );
    assert.ok(parsed);
    const row = parsed.snapshot.quotes?.SPCX;
    assert.equal(row?.mark, 147.2);
    assert.equal(row?.extendedPrice, 150.21);
    assert.equal(row?.priceTime, undefined);
    assert.equal(row?.extendedPriceTime, undefined);
    assert.equal(candlePatchTimeMs(row, new Date(NOW)), null);
  });

  it("keeps an epoch clock and ignores a clock that is not a time", () => {
    const parsed = parsePhonePush(
      body({
        SPCX: {
          mark: 147.2,
          last: 147.09,
          close: 149.25,
          change: null,
          changePercent: null,
          extendedPrice: 150.21,
          priceTime: "not-a-time",
          extendedPriceTime: quoteMsForBundle(),
          updatedAt: "2026-12-16T22:49:00.000Z",
        },
      }),
    );
    assert.ok(parsed);
    const row = parsed.snapshot.quotes?.SPCX;
    assert.equal(row?.priceTime, undefined);
    assert.equal(row?.extendedPriceTime, new Date(at(2026, 12, 16, 17, 47)).toISOString());
  });
});

function quoteMsForBundle(): number {
  return at(2026, 12, 16, 17, 47);
}
