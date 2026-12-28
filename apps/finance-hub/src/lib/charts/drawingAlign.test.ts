import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { addBusinessDays, addDaysIso, addMonthsIso, futureTimes, zonedUtcSeconds } from "@/lib/charts/bars";
import {
  coordinateFromLogical,
  drawingLogicalIndex,
  shiftDrawingAnchor,
  timeFromLogicalIndex,
} from "@/lib/charts/drawingAlign";
import { sessionBarsPerDay } from "@/lib/charts/futureDraw";
import { candlePriceRange } from "@/lib/charts/referenceScale";
import type { ChartInterval, ChartTime } from "@/lib/charts/types";

function bars(times: readonly ChartTime[]): Array<{ time: ChartTime }> {
  return times.map((time) => ({ time }));
}

function businessDays(start: string, count: number): string[] {
  const out: string[] = [];
  let cursor = start;
  for (let i = 0; i < count; i++) {
    out.push(cursor);
    cursor = addBusinessDays(cursor, 1);
  }
  return out;
}

function sessionsBetween(from: string, to: string): number {
  let n = 0;
  let cursor = from;
  while (cursor < to && n < 5000) {
    cursor = addBusinessDays(cursor, 1);
    n += 1;
  }
  return cursor === to ? n : -1;
}

function weekStarts(start: string, count: number): string[] {
  const out: string[] = [];
  let cursor = start;
  for (let i = 0; i < count; i++) {
    out.push(cursor);
    cursor = addDaysIso(cursor, 7);
  }
  return out;
}

function monthStarts(start: string, count: number): string[] {
  const out: string[] = [];
  let cursor = start;
  for (let i = 0; i < count; i++) {
    out.push(cursor);
    cursor = addMonthsIso(cursor, 1);
  }
  return out;
}

function sessionBars(day: string, interval: "5m" | "15m" | "60m"): number[] {
  const [y, m, d] = day.split("-").map(Number);
  const open = zonedUtcSeconds(y!, m!, d!, 9, 30);
  const step = interval === "5m" ? 300 : interval === "15m" ? 900 : 3600;
  return Array.from({ length: sessionBarsPerDay(interval) }, (_, i) => open + i * step);
}

function linePrice(index: number, aIndex: number, aPrice: number, bIndex: number, bPrice: number): number {
  const span = bIndex - aIndex;
  if (span === 0) return aPrice;
  return aPrice + ((bPrice - aPrice) * (index - aIndex)) / span;
}

describe("drawing translation across calendar timeframes", () => {
  const daily = businessDays("2024-01-02", 45);
  const weekly = weekStarts("2024-01-01", 10);
  const monthly = monthStarts("2024-01-01", 6);

  it("places daily, weekly, and monthly anchors on each other's bars", () => {
    assert.equal(drawingLogicalIndex("2024-01-02", bars(daily), "1d"), 0);
    assert.equal(drawingLogicalIndex("2024-01-08", bars(weekly), "1wk"), 1);
    assert.equal(drawingLogicalIndex("2024-03-01", bars(monthly), "1mo"), 2);

    const wednesday = drawingLogicalIndex("2024-01-03", bars(weekly), "1wk");
    assert.ok(wednesday != null);
    assert.ok(Math.abs(wednesday - (0 + 2 / 7)) < 1e-9);

    const midMonth = drawingLogicalIndex("2024-01-15", bars(monthly), "1mo");
    assert.ok(midMonth != null);
    assert.ok(Math.abs(midMonth - 14 / 31) < 1e-9);

    assert.equal(drawingLogicalIndex("2024-01-01", bars(daily), "1d"), -1);
    const jan8OnDaily = drawingLogicalIndex("2024-01-08", bars(daily), "1d");
    assert.equal(jan8OnDaily, daily.indexOf("2024-01-08"));
    const feb1OnDaily = drawingLogicalIndex("2024-02-01", bars(daily), "1d");
    assert.equal(feb1OnDaily, daily.indexOf("2024-02-01"));

    const open = zonedUtcSeconds(2024, 1, 3, 14, 0);
    assert.equal(drawingLogicalIndex(open, bars(daily), "1d"), daily.indexOf("2024-01-03"));
    const onWeek = drawingLogicalIndex(open, bars(weekly), "1wk");
    assert.ok(onWeek != null && Math.abs(onWeek - 2 / 7) < 1e-9);
  });

  it("extrapolates calendar anchors before the series and into future whitespace", () => {
    const early = drawingLogicalIndex("2023-12-01", bars(weekly), "1wk");
    assert.ok(early != null && early < 0);
    assert.equal(timeFromLogicalIndex(weekly, early, "1wk"), "2023-12-01");

    const beforeMonth = drawingLogicalIndex("2023-11-01", bars(monthly), "1mo");
    assert.ok(beforeMonth != null && beforeMonth < 0);
    assert.equal(timeFromLogicalIndex(monthly, beforeMonth, "1mo"), "2023-11-01");

    const withSpace = daily.concat(futureTimes(daily[daily.length - 1]!, "1d", 40) as string[]);
    const futureDay = withSpace[withSpace.length - 5]!;
    assert.equal(drawingLogicalIndex(futureDay, bars(withSpace), "1d"), withSpace.length - 5);

    const beyond = drawingLogicalIndex("2024-06-03", bars(weekly), "1wk");
    assert.ok(beyond != null && beyond > weekly.length - 1);
    assert.equal(timeFromLogicalIndex(weekly, beyond, "1wk"), "2024-06-03");

    const futureMonth = drawingLogicalIndex("2024-09-01", bars(monthly), "1mo");
    assert.ok(futureMonth != null && futureMonth > monthly.length - 1);
    assert.equal(timeFromLogicalIndex(monthly, futureMonth, "1mo"), "2024-09-01");
  });
});

describe("drawing translation from daily anchors onto intraday bars", () => {
  const today = "2024-01-16";
  const intervals = ["5m", "15m", "60m"] as const;

  for (const interval of intervals) {
    const perDay = sessionBarsPerDay(interval);
    const todayBars = sessionBars(today, interval);

    it(`maps a daily trendline onto ${interval} bars, including anchors outside the loaded session`, () => {
      const series = bars(todayBars);
      const left = drawingLogicalIndex("2024-01-02", series, interval);
      const right = drawingLogicalIndex("2024-02-02", series, interval);
      const back = sessionsBetween("2024-01-02", today);
      const ahead = sessionsBetween(today, "2024-02-02");
      assert.equal(back > 0, true);
      assert.equal(ahead > 0, true);
      assert.ok(left != null && right != null);
      assert.ok(Math.abs(left - -back * perDay) < 1e-6);
      assert.ok(Math.abs(right - ahead * perDay) < 1e-6);
      const between = drawingLogicalIndex("2024-01-04", series, interval)! - drawingLogicalIndex("2024-01-02", series, interval)!;
      assert.ok(Math.abs(between - 2 * perDay) < 1e-6);

      const atOpen = linePrice(0, left, 100, right, 200);
      const expected = 100 + (100 * back) / (back + ahead);
      assert.ok(Math.abs(atOpen - expected) < 1e-6);

      const rawSeconds = (zonedUtcSeconds(2024, 1, 2, 9, 30) - todayBars[0]!) / (interval === "5m" ? 300 : interval === "15m" ? 900 : 3600);
      assert.ok(Math.abs(left - rawSeconds) > perDay);
    });
  }

  it("lands a daily date on that session's open and keeps a fraction inside a 15m bar", () => {
    const twoDays = sessionBars("2024-01-02", "5m").concat(sessionBars("2024-01-03", "5m"));
    assert.equal(drawingLogicalIndex("2024-01-02", bars(twoDays), "5m"), 0);
    assert.equal(drawingLogicalIndex("2024-01-03", bars(twoDays), "5m"), 78);
    const during = drawingLogicalIndex(zonedUtcSeconds(2024, 1, 2, 9, 32), bars(twoDays), "5m");
    assert.ok(during != null && during > 0 && during < 1);

    const quarter = sessionBars("2024-01-02", "15m");
    const at = drawingLogicalIndex(quarter[0]! + 450, bars(quarter), "15m");
    assert.ok(at != null && Math.abs(at - 0.5) < 1e-9);
  });

  it("uses future whitespace bars when they are already on the series", () => {
    const real = sessionBars("2024-01-16", "60m");
    const extra = futureTimes(real[real.length - 1]!, "60m", 8) as number[];
    const times = real.concat(extra);
    assert.equal(drawingLogicalIndex(extra[3]!, bars(times), "60m"), real.length + 3);
    const past = drawingLogicalIndex("2024-01-12", bars(times), "60m");
    assert.ok(past != null && past < 0);
    assert.equal(past, -sessionsBetween("2024-01-12", "2024-01-16") * sessionBarsPerDay("60m"));
  });
});

describe("editing a drawing on another timeframe", () => {
  it("keeps the saved time on a pure price drag and shifts a daily anchor by whole sessions", () => {
    const view: ChartInterval = "5m";
    const times = sessionBars("2024-01-16", "5m");
    const held = shiftDrawingAnchor({ time: "2024-01-02", price: 100 }, times, view, 0, 4);
    assert.equal(held.time, "2024-01-02");
    assert.equal(held.price, 104);

    const moved = shiftDrawingAnchor({ time: "2024-01-02", price: 100 }, times, view, sessionBarsPerDay("5m"), 0);
    assert.equal(moved.time, zonedUtcSeconds(2024, 1, 3, 9, 30));
    const daily = businessDays("2024-01-02", 5);
    assert.equal(drawingLogicalIndex(moved.time, bars(daily), "1d"), daily.indexOf("2024-01-03"));

    const friday = shiftDrawingAnchor(
      { time: "2024-01-05", price: 50 },
      sessionBars("2024-01-16", "15m"),
      "15m",
      sessionBarsPerDay("15m"),
      0,
    );
    assert.equal(typeof friday.time, "number");
    assert.equal(drawingLogicalIndex(friday.time, bars(daily), "1d"), daily.indexOf("2024-01-08"));
  });

  it("round-trips an anchor that sits in future whitespace or before the first bar", () => {
    const weekly = weekStarts("2024-01-08", 4);
    for (const sample of ["2023-12-11", "2024-02-26"]) {
      const index = drawingLogicalIndex(sample, bars(weekly), "1wk");
      assert.ok(index != null);
      assert.equal(timeFromLogicalIndex(weekly, index, "1wk"), sample);
    }
    const monthly = monthStarts("2024-03-01", 3);
    for (const sample of ["2024-01-01", "2024-07-01"]) {
      const index = drawingLogicalIndex(sample, bars(monthly), "1mo");
      assert.ok(index != null);
      assert.equal(timeFromLogicalIndex(monthly, index, "1mo"), sample);
    }
    const intraday = sessionBars("2024-01-16", "15m");
    const earlier = zonedUtcSeconds(2024, 1, 4, 9, 30);
    const later = zonedUtcSeconds(2024, 1, 18, 10, 0);
    for (const sample of [earlier, later]) {
      const index = drawingLogicalIndex(sample, intraday, "15m");
      assert.ok(index != null);
      const back = timeFromLogicalIndex(intraday, index, "15m");
      assert.equal(back, sample);
    }
  });
});

/** lightweight-charts 5.3.0 returns 0 for any non-integer logical index. Integer bars still map off-screen. */
function lwc53LogicalToCoordinate(
  logical: number,
  opts: { first?: number; origin: number; spacing: number },
): number | null {
  if (!Number.isInteger(logical)) return 0;
  const first = opts.first ?? 0;
  return opts.origin + (logical - first) * opts.spacing;
}

describe("screen coordinate for an off-series anchor", () => {
  it("keeps a finite x when the scale cannot see the logical index", () => {
    const onScale = coordinateFromLogical(4.5, (logical) => logical * 10);
    assert.equal(onScale, 45);
    const off = coordinateFromLogical(-780, (logical) => (logical === 0 ? 100 : logical === 1 ? 108 : null));
    assert.equal(off, 100 + (108 - 100) * -780);
    assert.equal(coordinateFromLogical(Number.NaN, () => 0), null);
  });

  it("interpolates fractional indices instead of pinning them to the left edge", () => {
    const scale = { origin: 40, spacing: 12 };
    const toX = (logical: number) => lwc53LogicalToCoordinate(logical, scale);
    assert.equal(toX(2.4), 0);
    const mid = coordinateFromLogical(2.4, toX);
    assert.equal(mid, 40 + 2.4 * 12);
    assert.notEqual(mid, 0);

    const a = coordinateFromLogical(3, toX);
    const b = coordinateFromLogical(7.5, toX);
    assert.equal(a, 40 + 3 * 12);
    assert.equal(b, 40 + 7.5 * 12);
    const rolled = { ...scale, origin: 10 };
    const toRolled = (logical: number) => lwc53LogicalToCoordinate(logical, rolled);
    assert.equal(coordinateFromLogical(3, toRolled), 10 + 3 * 12);
    assert.equal(coordinateFromLogical(7.5, toRolled), 10 + 7.5 * 12);
    const slopeBefore = (b! - a!) / (7.5 - 3);
    const slopeAfter =
      (coordinateFromLogical(7.5, toRolled)! - coordinateFromLogical(3, toRolled)!) / (7.5 - 3);
    assert.equal(slopeBefore, 12);
    assert.equal(slopeAfter, 12);
  });

  it("places daily-drawn endpoints on weekly and monthly bars without a left-edge pin", () => {
    const weekly = weekStarts("2024-01-01", 10);
    const monthly = monthStarts("2024-01-01", 6);
    const weekScale = { origin: 24, spacing: 18 };
    const monthScale = { origin: 16, spacing: 28 };
    const weekX = (logical: number) => lwc53LogicalToCoordinate(logical, weekScale);
    const monthX = (logical: number) => lwc53LogicalToCoordinate(logical, monthScale);

    const monday = drawingLogicalIndex("2024-01-08", bars(weekly), "1wk");
    const wednesday = drawingLogicalIndex("2024-01-03", bars(weekly), "1wk");
    assert.equal(monday, 1);
    assert.ok(wednesday != null && !Number.isInteger(wednesday));
    assert.equal(weekX(wednesday!), 0);
    assert.equal(coordinateFromLogical(monday!, weekX), 24 + 1 * 18);
    assert.equal(coordinateFromLogical(wednesday!, weekX), 24 + wednesday! * 18);

    const monthStart = drawingLogicalIndex("2024-03-01", bars(monthly), "1mo");
    const midMonth = drawingLogicalIndex("2024-01-15", bars(monthly), "1mo");
    assert.equal(monthStart, 2);
    assert.ok(midMonth != null && !Number.isInteger(midMonth));
    assert.equal(monthX(midMonth!), 0);
    assert.equal(coordinateFromLogical(monthStart!, monthX), 16 + 2 * 28);
    assert.equal(coordinateFromLogical(midMonth!, monthX), 16 + midMonth! * 28);

    const zoomedWeek = { ...weekScale, origin: 8, spacing: 30 };
    const zoomedX = (logical: number) => lwc53LogicalToCoordinate(logical, zoomedWeek);
    const left = coordinateFromLogical(wednesday!, zoomedX)!;
    const right = coordinateFromLogical(monday!, zoomedX)!;
    assert.ok(Math.abs((right - left) / (monday! - wednesday!) - 30) < 1e-9);
  });

  it("extrapolates a fractional off-screen index from whole-bar spacing", () => {
    const scale = { origin: 50, spacing: 10 };
    const toX = (logical: number) => lwc53LogicalToCoordinate(logical, scale);
    assert.equal(toX(-2.25), 0);
    const before = coordinateFromLogical(-2.25, toX);
    assert.equal(before, 50 + -2.25 * 10);
    assert.notEqual(before, 0);

    const after = coordinateFromLogical(10.4, toX);
    assert.equal(after, 50 + 10.4 * 10);

    const scrolled = { first: 4, origin: 20, spacing: 14 };
    const scrolledX = (logical: number) => lwc53LogicalToCoordinate(logical, scrolled);
    assert.equal(scrolledX(1.5), 0);
    const offLeft = coordinateFromLogical(1.5, scrolledX);
    assert.equal(offLeft, 20 + (1.5 - 4) * 14);
    const stillOn = coordinateFromLogical(6, scrolledX);
    assert.equal(stillOn, 20 + (6 - 4) * 14);

    const sparse = (logical: number) => {
      if (!Number.isInteger(logical)) return 0;
      if (logical === 0) return 50;
      if (logical === 1) return 60;
      return null;
    };
    assert.equal(coordinateFromLogical(-2.25, sparse), 50 + (60 - 50) * -2.25);
    assert.equal(coordinateFromLogical(10.4, sparse), 50 + (60 - 50) * 10.4);
  });

  it("looks up 5000 anchors on a 2500-bar series well under 150ms", () => {
    const dailyTimes = businessDays("2016-01-04", 2500);
    const daily = bars(dailyTimes);
    const dailyStarted = Date.now();
    for (let i = 0; i < 5000; i++) {
      const index = i % dailyTimes.length;
      assert.equal(drawingLogicalIndex(dailyTimes[index]!, daily, "1d"), index);
    }
    const dailyMs = Date.now() - dailyStarted;
    assert.ok(dailyMs < 150, `daily lookups took ${dailyMs}ms`);

    const intradayTimes: number[] = [];
    let day = "2016-01-04";
    while (intradayTimes.length < 2500) {
      intradayTimes.push(...sessionBars(day, "5m"));
      day = addBusinessDays(day, 1);
    }
    intradayTimes.length = 2500;
    const intraday = bars(intradayTimes);
    const intradayStarted = Date.now();
    for (let i = 0; i < 5000; i++) {
      const index = i % intradayTimes.length;
      assert.equal(drawingLogicalIndex(intradayTimes[index]!, intraday, "5m"), index);
    }
    const intradayMs = Date.now() - intradayStarted;
    assert.ok(intradayMs < 150, `intraday lookups took ${intradayMs}ms`);
  });

  it("leaves candle autoscale on the bars when a drawing price is far away", () => {
    const bars = [
      { low: 90, high: 110 },
      { low: 95, high: 112 },
    ];
    assert.deepEqual(candlePriceRange(bars), candlePriceRange(bars, [5, 400]));
  });
});
