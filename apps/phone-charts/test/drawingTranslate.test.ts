import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { addBusinessDays, addDaysIso, addMonthsIso, futureTimes, sessionDate, zonedUtcSeconds } from "@/lib/charts/bars";
import { coordinateFromLogical, drawingLogicalIndex, shiftDrawingAnchor, timeFromLogicalIndex } from "@/lib/charts/drawingAlign";
import { drawingsOnChart } from "@/lib/charts/drawings";
import { sessionBarsPerDay } from "@/lib/charts/futureDraw";
import { candlePriceRange } from "@/lib/charts/referenceScale";
import { PHONE_BAR_CAP, capBars } from "@/lib/phoneCharts/protocol";
import type { ChartCandle, ChartTime } from "@/lib/charts/types";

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

function candle(time: ChartTime, close: number): ChartCandle {
  return { time, open: close, high: close + 1, low: close - 1, close, volume: 1 };
}

describe("phone charts translate drawings across timeframes", () => {
  it("keeps daily, weekly, and monthly anchors on every calendar scale", () => {
    const daily = businessDays("2024-01-02", 60);
    const weekly = weekStarts("2024-01-01", 12);
    const monthly = monthStarts("2023-10-01", 8);
    assert.equal(drawingLogicalIndex("2024-01-02", bars(daily), "1d"), 0);
    assert.ok(Math.abs(drawingLogicalIndex("2024-01-03", bars(weekly), "1wk")! - 2 / 7) < 1e-9);
    assert.ok(Math.abs(drawingLogicalIndex("2024-01-15", bars(monthly), "1mo")! - (3 + 14 / 31)) < 1e-9);
    assert.equal(drawingLogicalIndex("2024-01-08", bars(daily), "1d"), daily.indexOf("2024-01-08"));
    assert.ok(Math.abs(drawingLogicalIndex("2024-02-01", bars(weekly), "1wk")! - (weekly.indexOf("2024-01-29") + 3 / 7)) < 1e-9);
    const earlyWeek = drawingLogicalIndex("2023-11-06", bars(weekly), "1wk");
    assert.ok(earlyWeek != null && earlyWeek < 0);
    assert.equal(timeFromLogicalIndex(weekly, earlyWeek, "1wk"), "2023-11-06");
    const futureMonth = drawingLogicalIndex("2024-08-01", bars(monthly), "1mo");
    assert.ok(futureMonth != null && futureMonth > monthly.length);
    assert.equal(timeFromLogicalIndex(monthly, futureMonth, "1mo"), "2024-08-01");
  });

  it("places a daily trendline on a short 5m, 15m, and 60m window", () => {
    const days = businessDays("2023-06-01", 180);
    for (const interval of ["5m", "15m", "60m"] as const) {
      const perDay = sessionBarsPerDay(interval);
      const all = days.flatMap((day) => sessionBars(day, interval));
      const cap = interval === "15m" ? PHONE_BAR_CAP["5m"] : PHONE_BAR_CAP[interval];
      const keep = Math.max(perDay, Math.floor(Math.min(all.length, cap) / perDay) * perDay);
      const window = all.slice(-keep);
      const loaded = capBars(window.map((time) => candle(time, 10)), interval === "15m" ? "5m" : interval);
      const series = bars(loaded.map((bar) => bar.time));
      const first = series[0]!.time as number;
      const firstDay = sessionDate(first);
      const left = drawingLogicalIndex("2023-06-01", series, interval);
      const right = drawingLogicalIndex("2024-04-01", series, interval);
      assert.ok(left != null && left < 0);
      assert.ok(right != null && right > series.length - 1);
      assert.ok(Math.abs(left - -sessionsBetween("2023-06-01", firstDay) * perDay) < 1e-6);
      assert.equal(drawingLogicalIndex(first, series, interval), 0);
      const price = 80 + ((140 - 80) * (0 - left)) / (right - left);
      assert.ok(price > 80 && price < 140);
    }
  });

  it("uses future whitespace and does not rewrite a saved date when the drag has no bar shift", () => {
    const real = sessionBars("2024-01-16", "60m");
    const extra = futureTimes(real[real.length - 1]!, "60m", 6) as number[];
    const times = real.concat(extra);
    assert.equal(drawingLogicalIndex(extra[2]!, bars(times), "60m"), real.length + 2);
    const held = shiftDrawingAnchor({ time: "2023-12-15", price: 20 }, times, "60m", 0, 1.5);
    assert.equal(held.time, "2023-12-15");
    assert.equal(held.price, 21.5);
    const shifted = shiftDrawingAnchor({ time: "2024-01-12", price: 20 }, times, "60m", sessionBarsPerDay("60m"), 0);
    assert.equal(shifted.time, zonedUtcSeconds(2024, 1, 15, 9, 30));
  });

  it("keeps every saved drawing and a finite x for an anchor before the first candle", () => {
    const shown = drawingsOnChart([
      {
        id: "trend",
        type: "trend" as const,
        a: { time: "2024-01-02", price: 10 },
        b: { time: "2024-02-02", price: 12 },
        color: "#E4E4E7",
        width: 2 as const,
        dash: "solid" as const,
      },
      {
        id: "ray",
        type: "ray" as const,
        a: { time: zonedUtcSeconds(2024, 1, 16, 9, 30), price: 11 },
        b: { time: zonedUtcSeconds(2024, 1, 16, 10, 30), price: 11.5 },
        color: "#E4E4E7",
        width: 2 as const,
        dash: "solid" as const,
      },
    ]);
    assert.deepEqual(shown.map((drawing) => drawing.id), ["trend", "ray"]);
    const x = coordinateFromLogical(-200, (logical) => (logical === 0 || logical === 1 ? 20 + logical * 4 : null));
    assert.equal(x, 20 - 200 * 4);
    assert.deepEqual(candlePriceRange([{ low: 10, high: 12 }]), candlePriceRange([{ low: 10, high: 12 }], [1, 80]));
  });
});
