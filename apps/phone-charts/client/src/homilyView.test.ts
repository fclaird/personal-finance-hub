import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ChartCandle } from "@/lib/charts/types";

import { buildPhoneHomilyView, phoneHomilyFlags } from "./homilyView";

function dailyBars(count: number): ChartCandle[] {
  const bars: ChartCandle[] = [];
  let day = Date.UTC(2025, 0, 2);
  let close = 100;
  while (bars.length < count) {
    const date = new Date(day);
    const wd = date.getUTCDay();
    if (wd !== 0 && wd !== 6) {
      const drift = Math.sin(bars.length / 9) * 1.4;
      close = Math.max(20, close + drift);
      bars.push({
        time: date.toISOString().slice(0, 10),
        open: close - 0.6,
        high: close + 1.8,
        low: close - 1.7,
        close,
        volume: 1_000_000 + bars.length * 1200,
      });
    }
    day += 86_400_000;
  }
  return bars;
}

describe("phone Homily cloud views", () => {
  it("computes ribbon and Volatility Hole for the Vol Hole mode", () => {
    const flags = phoneHomilyFlags("volhole");
    assert.equal(flags.bbe, true);
    assert.equal(flags.squeeze, true);
    assert.equal(flags.gcand, false);
    assert.equal(flags.cyq, false);
    const view = buildPhoneHomilyView(dailyBars(160), "volhole");
    assert.ok(view);
    assert.ok(view.ribbon && view.ribbon.length === 160);
    assert.equal(view.gcand, null);
    assert.equal(view.cyq, null);
    assert.equal(view.hvn.length, 0);
  });

  it("computes the Homily / Singapore price-pane suite", () => {
    const flags = phoneHomilyFlags("homily");
    assert.equal(flags.bbe, true);
    assert.equal(flags.squeeze, true);
    assert.equal(flags.gcand, true);
    assert.equal(flags.cyq, true);
    assert.equal(flags.hvn, true);
    assert.equal(flags.macd, false);
    const view = buildPhoneHomilyView(dailyBars(220), "homily");
    assert.ok(view);
    assert.ok(view.ribbon && view.ribbon.length === 220);
    assert.ok(view.gcand && view.gcand.length === 220);
    assert.ok(view.cyq);
    assert.ok(view.hvn.length >= 0);
  });

  it("skips Homily work when Cloud is Off or Basic", () => {
    assert.equal(buildPhoneHomilyView(dailyBars(40), "off"), null);
    assert.equal(buildPhoneHomilyView(dailyBars(40), "basic"), null);
    assert.equal(phoneHomilyFlags("basic").squeeze, false);
  });
});
