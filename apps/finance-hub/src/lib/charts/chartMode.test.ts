import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { applyChartMode, enableHomilyModeSuite, sanitizeChartMode } from "@/lib/charts/chartMode";
import { DEFAULT_HOMILY, DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";
import { DEFAULT_MARKET_SURGE, sanitizeMarketSurgeSettings } from "@/lib/charts/marketSurge/settings";
import { CHART_PREFS_KEY, defaultChartPrefs, readChartPrefs, writeChartPrefs } from "@/lib/charts/chartPrefs";

function memory() {
  const box = new Map<string, string>();
  return {
    box,
    getItem: (key: string) => box.get(key) ?? null,
    setItem: (key: string, value: string) => {
      box.set(key, value);
    },
  };
}

describe("chart mode defaults", () => {
  it("defaults missing or garbage modes to standard", () => {
    assert.equal(sanitizeChartMode(undefined), "standard");
    assert.equal(sanitizeChartMode("nope"), "standard");
    assert.equal(sanitizeChartMode("homily"), "homily");
    assert.equal(sanitizeChartMode("marketsurge"), "marketsurge");
    assert.equal(defaultChartPrefs().chartMode, "standard");
    assert.deepEqual(defaultChartPrefs().marketSurge, DEFAULT_MARKET_SURGE);
  });
});

describe("chart mode preference persistence", () => {
  it("round-trips the selected mode and MarketSurge toggles", () => {
    const storage = memory();
    const edited = defaultChartPrefs();
    edited.chartMode = "marketsurge";
    edited.marketSurge = { ...DEFAULT_MARKET_SURGE, pivot: false, rs: false };
    writeChartPrefs(storage, edited);
    const restored = readChartPrefs(storage);
    assert.equal(restored.chartMode, "marketsurge");
    assert.equal(restored.marketSurge.pivot, false);
    assert.equal(restored.marketSurge.rs, false);
    assert.equal(restored.marketSurge.stats, true);
    assert.equal(storage.box.get(CHART_PREFS_KEY)?.includes("marketsurge"), true);
  });

  it("keeps older saved prefs on standard without resetting the ribbon", () => {
    const storage = memory();
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        interval: "1d",
        indicators: { maVisible: true },
      }),
    );
    const restored = readChartPrefs(storage);
    assert.equal(restored.chartMode, "standard");
    assert.equal(restored.marketSurge.volume, true);
    assert.equal(restored.indicators.ma[0]!.period, 20);
  });
});

describe("chart mode indicator switching", () => {
  it("turns the Homily suite on with Volatility Hole as the primary signal", () => {
    const next = applyChartMode(DEFAULT_INDICATORS, "homily");
    assert.equal(next.homily.visible, true);
    assert.equal(next.homily.macd, true);
    assert.equal(next.homily.rsi, true);
    assert.equal(next.homily.mcdx, true);
    assert.equal(next.homily.te, true);
    assert.equal(next.homily.bbe, true);
    assert.equal(next.homily.gcand, true);
    assert.equal(next.homily.cyq, true);
    assert.equal(next.homily.squeeze, true);
  });

  it("hides Homily when leaving that mode and restores a saved subset later", () => {
    const homilyOn = applyChartMode(
      { ...DEFAULT_INDICATORS, homily: { ...DEFAULT_HOMILY, visible: true, macd: true, bbe: true } },
      "standard",
    );
    assert.equal(homilyOn.homily.visible, false);
    assert.equal(homilyOn.homily.macd, true);
    const back = applyChartMode(homilyOn, "homily");
    assert.equal(back.homily.visible, true);
    assert.equal(back.homily.macd, true);
    assert.equal(back.homily.rsi, false);
  });

  it("turns Volatility Hole on when enabling the Homily mode suite from defaults", () => {
    const suite = enableHomilyModeSuite(DEFAULT_HOMILY);
    assert.equal(suite.squeeze, true);
    assert.equal(suite.visible, true);
  });

  it("sanitizes MarketSurge toggles and keeps missing flags on", () => {
    const clean = sanitizeMarketSurgeSettings({ stats: false, pivot: "nope" });
    assert.equal(clean.stats, false);
    assert.equal(clean.pivot, true);
    assert.equal(clean.rs, true);
  });
});
