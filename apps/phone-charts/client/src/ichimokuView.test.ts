import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";
import type { ChartCandle } from "@/lib/charts/types";

import {
  buildPhoneIchimokuView,
  phoneIchimokuCloudOn,
  phoneIchimokuLineOn,
  phoneOverlayAutoscale,
} from "./ichimokuView";

function dailyBars(count: number): ChartCandle[] {
  const bars: ChartCandle[] = [];
  let day = Date.UTC(2026, 0, 2);
  while (bars.length < count) {
    const date = new Date(day);
    const wd = date.getUTCDay();
    if (wd !== 0 && wd !== 6) {
      const close = 100 + bars.length;
      bars.push({
        time: date.toISOString().slice(0, 10),
        open: close - 1,
        high: close + 2,
        low: close - 2,
        close,
        volume: 1000,
      });
    }
    day += 86_400_000;
  }
  return bars;
}

describe("phone Ichimoku view", () => {
  it("falls back to desktop defaults and projects the cloud into future whitespace", () => {
    const bars = dailyBars(80);
    const view = buildPhoneIchimokuView(bars, "1d", null);
    assert.equal(view.settings.conversion, DEFAULT_INDICATORS.ichimoku.conversion);
    assert.equal(view.settings.displacement, 26);
    assert.ok(view.futureCount >= 26);
    assert.equal(view.candleData.length, bars.length + view.futureCount);
    assert.equal(view.candleData[bars.length]?.open, undefined);
    const last = bars[bars.length - 1]!.time;
    const futureCloud = view.cloud.filter((point) => String(point.time) > String(last));
    assert.ok(futureCloud.length > 0, "cloud should continue past the last candle");
    const lastSpan = view.spanA[view.spanA.length - 1];
    assert.ok(lastSpan && String(lastSpan.time) > String(last));
    const futureTimes = new Set(view.times.slice(bars.length));
    assert.equal(futureCloud.every((point) => futureTimes.has(point.time)), true);
  });

  it("uses synced periods and keeps overlay autoscale off the candle scale", () => {
    const bars = dailyBars(90);
    const view = buildPhoneIchimokuView(bars, "1d", {
      ...DEFAULT_INDICATORS.ichimoku,
      conversion: 7,
      displacement: 10,
      cloudVisible: false,
      conversionVisible: false,
    });
    assert.equal(view.settings.conversion, 7);
    assert.equal(view.settings.displacement, 10);
    const last = bars[bars.length - 1]!.time;
    const projected = view.spanB.filter((point) => String(point.time) > String(last));
    assert.ok(projected.length >= 10);
    assert.equal(phoneOverlayAutoscale(), null);
    assert.equal(phoneIchimokuCloudOn(view.settings, true), false);
    assert.equal(phoneIchimokuLineOn(true, view.settings.conversionVisible), false);
    assert.equal(phoneIchimokuLineOn(true, view.settings.baseVisible), true);
    assert.equal(phoneIchimokuLineOn(false, true), false);
  });
});
