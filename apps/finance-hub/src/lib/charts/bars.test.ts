import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { addBusinessDays, aggregateCandles, futureTimes, nextRegularBar, previousRegularBar, sessionDate, zonedUtcSeconds } from "@/lib/charts/bars";
import { futureWhitespaceBars } from "@/lib/charts/futureDraw";
import { DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";
import { buildChartModel, expiryGuide, seriesProblems } from "@/lib/charts/model";
import type { ChartCandle } from "@/lib/charts/types";
import { volumeProfile } from "@/lib/charts/volumeProfile";

describe("session dates and future bars", () => {
  it("reads a New York session date from a UTC timestamp", () => {
    const ts = Date.UTC(2024, 0, 2, 14, 30) / 1000;
    assert.equal(sessionDate(ts), "2024-01-02");
    const late = Date.UTC(2024, 0, 3, 1, 0) / 1000;
    assert.equal(sessionDate(late), "2024-01-02");
  });

  it("steps Friday forward to Monday", () => {
    assert.equal(addBusinessDays("2024-01-05", 1), "2024-01-08");
    assert.deepEqual(futureTimes("2024-01-05", "1d", 2), ["2024-01-08", "2024-01-09"]);
  });

  it("places the next 5-minute bar on Monday's open after Friday's close", () => {
    const friday1555 = Date.UTC(2024, 0, 5, 20, 55) / 1000;
    const mondayOpen = Date.UTC(2024, 0, 8, 14, 30) / 1000;
    assert.equal(nextRegularBar(friday1555, 5), mondayOpen);
    assert.equal(nextRegularBar(friday1555 + 19, 5), mondayOpen);
    assert.equal(zonedUtcSeconds(2024, 7, 8, 9, 30), Date.UTC(2024, 6, 8, 13, 30) / 1000);
  });

  it("aligns the next bar to the session grid strictly after an unaligned forming print", () => {
    const open = zonedUtcSeconds(2024, 1, 5, 9, 30);
    const forming = open + 5 * 60 + 19;
    assert.equal(nextRegularBar(forming, 5), open + 10 * 60);
    assert.equal(nextRegularBar(forming, 60), open + 60 * 60);
    assert.equal(nextRegularBar(open + 35 * 60 + 19, 15), open + 45 * 60);
    assert.equal(previousRegularBar(forming, 5), open + 5 * 60);
    assert.equal(nextRegularBar(previousRegularBar(open + 15 * 60, 5), 5), open + 15 * 60);
    const ahead = futureTimes(forming, "5m", 4);
    assert.deepEqual(ahead, [open + 10 * 60, open + 15 * 60, open + 20 * 60, open + 25 * 60]);
    for (const time of ahead) {
      assert.equal(typeof time, "number");
      assert.ok((time as number) > forming);
      assert.equal(((time as number) - open) % (5 * 60), 0);
    }
  });
});

describe("aggregate candles", () => {
  it("rolls two daily bars into the Monday week", () => {
    const bars: ChartCandle[] = [
      { time: "2024-01-01", open: 1, high: 5, low: 0.5, close: 4, volume: 10 },
      { time: "2024-01-02", open: 4, high: 6, low: 3, close: 5, volume: 7 },
      { time: "2024-01-08", open: 5, high: 8, low: 4, close: 7, volume: 3 },
    ];
    const weekly = aggregateCandles(bars, "1wk");
    assert.equal(weekly.length, 2);
    assert.equal(weekly[0]!.time, "2024-01-01");
    assert.equal(weekly[0]!.open, 1);
    assert.equal(weekly[0]!.high, 6);
    assert.equal(weekly[0]!.low, 0.5);
    assert.equal(weekly[0]!.close, 5);
    assert.equal(weekly[0]!.volume, 17);
    assert.equal(weekly[1]!.time, "2024-01-08");
    assert.equal(weekly[1]!.close, 7);
  });
});

describe("volume profile", () => {
  it("splits an up bar evenly across two bins", () => {
    const bins = volumeProfile([{ open: 1, high: 10, low: 0, close: 9, volume: 100 }], 2);
    assert.equal(bins.length, 2);
    assert.ok(Math.abs(bins[0]!.up - 50) < 1e-9);
    assert.ok(Math.abs(bins[1]!.up - 50) < 1e-9);
    assert.equal(bins[0]!.down, 0);
  });

  it("keeps a down bar that stops at the first bin out of the second", () => {
    const bins = volumeProfile(
      [
        { open: 5, high: 2.5, low: 0, close: 1, volume: 100 },
        { open: 1, high: 5, low: 4, close: 4.5, volume: 0 },
      ],
      2,
    );
    assert.ok(Math.abs(bins[0]!.down - 100) < 1e-9);
    assert.equal(bins[1]!.down, 0);
    assert.equal(bins[0]!.up, 0);
  });
});

describe("chart model displacement", () => {
  it("plots span A on the bar 26 sessions ahead", () => {
    const candles: ChartCandle[] = Array.from({ length: 60 }, (_, i) => {
      const day = addBusinessDays("2024-01-02", i);
      return { time: day, open: 10, high: 12 + (i % 3), low: 8, close: 11, volume: 1000 };
    });
    const model = buildChartModel(candles, "1d", DEFAULT_INDICATORS, null);
    const horizon = futureWhitespaceBars("1d");
    assert.equal(model.times.length, candles.length + horizon);
    assert.equal(model.candles.length, candles.length);
    assert.deepEqual(seriesProblems(model, "1d"), []);
    const last = String(candles[59]!.time);
    const displaced = futureTimes(last, "1d", 26)[25];
    assert.equal(model.times[candles.length + 25], displaced);
    const slot = model.candleData[candles.length + 25]!;
    assert.equal(slot.time, displaced);
    assert.equal(slot.open, undefined);
    assert.equal(slot.close, undefined);
    assert.equal(model.cloud[model.cloud.length - 1]!.time, displaced);
    assert.notEqual(displaced, model.times[model.times.length - 1]);
    for (const series of model.mas) {
      const tail = series[series.length - 1];
      if (tail) assert.ok(String(tail.time) <= String(candles[candles.length - 1]!.time));
    }
    const source = 30;
    const plotted = model.spanA.find((point) => point.time === candles[source + 26]!.time);
    assert.ok(plotted);
    assert.equal(plotted!.value, model.valuesAt(source).leadingA);
  });

  it("keeps an unaligned forming bar and extended-hours prints on one increasing grid", () => {
    const open = zonedUtcSeconds(2024, 1, 5, 9, 30);
    const pre = zonedUtcSeconds(2024, 1, 5, 8, 0);
    const after = zonedUtcSeconds(2024, 1, 4, 18, 0);
    const candles: ChartCandle[] = [
      { time: after, open: 10, high: 11, low: 9, close: 10, volume: 0 },
      { time: pre, open: 10, high: 11, low: 9, close: 10.2, volume: 0 },
      { time: open, open: 10, high: 12, low: 9, close: 11, volume: 5 },
      { time: open + 5 * 60 + 19, open: 11, high: 11, low: 11, close: 11, volume: 0 },
    ];
    const daily: ChartCandle[] = Array.from({ length: 40 }, (_, i) => ({
      time: addBusinessDays("2023-12-01", i),
      open: 10,
      high: 12,
      low: 9,
      close: 10 + (i % 3),
      volume: 1,
    }));
    for (const interval of ["5m", "15m", "60m"] as const) {
      const model = buildChartModel(candles, interval, DEFAULT_INDICATORS, "2024-06-21", daily);
      assert.deepEqual(seriesProblems(model, interval), [], interval);
      const last = candles[candles.length - 1]!.time as number;
      for (const time of model.times.slice(candles.length)) {
        assert.equal(typeof time, "number");
        assert.ok((time as number) > last);
      }
      const step = interval === "5m" ? 5 : interval === "15m" ? 15 : 60;
      const firstFuture = model.times[candles.length] as number;
      assert.ok(firstFuture > last);
      assert.equal((firstFuture - open) % (step * 60), 0);
    }
    const dailyModel = buildChartModel(daily, "1d", DEFAULT_INDICATORS, "2024-06-21", null);
    assert.deepEqual(seriesProblems(dailyModel, "1d"), []);
    const weekly = aggregateCandles(daily, "1wk");
    const weekModel = buildChartModel(weekly, "1wk", DEFAULT_INDICATORS, null, null);
    assert.deepEqual(seriesProblems(weekModel, "1wk"), []);
  });

  it("places an expiry line on that date instead of the last candle", () => {
    const candles: ChartCandle[] = Array.from({ length: 30 }, (_, i) => ({
      time: addBusinessDays("2024-01-02", i),
      open: 10,
      high: 12,
      low: 8,
      close: 11,
      volume: 1,
    }));
    const model = buildChartModel(candles, "1d", DEFAULT_INDICATORS, "2024-03-15", null);
    const last = String(candles[candles.length - 1]!.time);
    const guide = expiryGuide(model.times, "1d", "2024-03-15");
    assert.ok(guide);
    assert.equal(guide!.time, "2024-03-15");
    assert.equal(guide!.label, "03-15");
    assert.notEqual(guide!.time, last);
    assert.equal(expiryGuide(model.times, "1d", "2024-03-16")?.time, "2024-03-15");
    assert.equal(expiryGuide(model.times, "1d", "2030-01-02"), null);
    const open = zonedUtcSeconds(2024, 1, 8, 9, 30);
    const intra: ChartCandle[] = [{ time: open, open: 1, high: 2, low: 1, close: 1, volume: 0 }];
    const intraModel = buildChartModel(intra, "5m", DEFAULT_INDICATORS, null, null);
    const monday = expiryGuide(intraModel.times, "5m", "2024-01-08");
    assert.equal(monday?.time, open);
    assert.equal(monday?.label, "01-08");
    const tuesday = futureTimes(open, "5m", 78).at(-1) as number;
    const next = expiryGuide(intraModel.times, "5m", sessionDate(tuesday));
    assert.equal(next?.time, tuesday);
    assert.ok(tuesday > open);
  });

  it("fills intraday future space with session times and no prices", () => {
    const friday = zonedUtcSeconds(2024, 1, 5, 15, 55);
    const candles: ChartCandle[] = [{ time: friday, open: 10, high: 11, low: 9, close: 10, volume: 1 }];
    const model = buildChartModel(candles, "5m", DEFAULT_INDICATORS, null);
    assert.equal(model.times.length, 1 + futureWhitespaceBars("5m"));
    assert.equal(model.times[1], futureTimes(friday, "5m", 1)[0]);
    assert.equal(model.candleData[1]!.open, undefined);
    assert.equal(model.candles.length, 1);
    assert.equal(model.volume.length, 1);
    assert.deepEqual(seriesProblems(model, "5m"), []);
  });

  it("seeds an EMA ribbon line from the first period instead of an SMA", () => {
    const candles: ChartCandle[] = Array.from({ length: 5 }, (_, i) => ({
      time: addBusinessDays("2024-01-02", i),
      open: 1,
      high: 1,
      low: 1,
      close: i + 1,
      volume: 1,
    }));
    const settings = {
      ...DEFAULT_INDICATORS,
      ma: [{ period: 3, type: "ema" as const, basis: "bar" as const, color: "#FFFFFF", width: 2 as const, visible: true }],
    };
    const model = buildChartModel(candles, "1d", settings, null);
    assert.equal(model.mas.length, 1);
    assert.equal(model.mas[0]![0]!.value, 2);
  });
});
