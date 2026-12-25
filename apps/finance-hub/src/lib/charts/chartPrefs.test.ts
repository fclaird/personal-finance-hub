import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHART_PREFS_KEY, defaultChartPrefs, readChartPrefs, writeChartPrefs } from "@/lib/charts/chartPrefs";
import { DEFAULT_DRAW_STYLE } from "@/lib/charts/drawings";
import { EXTENDED_HOURS_STORAGE_KEY } from "@/lib/charts/extendedHours";
import { DEFAULT_INDICATORS, INDICATOR_SETTINGS_KEY } from "@/lib/charts/indicatorSettings";
import { CHART_INTERVAL_STORAGE_KEY } from "@/lib/charts/intervals";
import { CHANGE_MODE_STORAGE_KEY, CHART_LIST_STORAGE_KEY } from "@/lib/charts/symbolList";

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

describe("chart prefs defaults", () => {
  it("returns the chart defaults when nothing is saved", () => {
    const prefs = readChartPrefs(memory());
    assert.equal(prefs.version, 2);
    assert.equal(prefs.interval, "1d");
    assert.equal(prefs.extendedHours, true);
    assert.equal(prefs.changeMode, "percent");
    assert.equal(prefs.magnet, false);
    assert.equal(prefs.logScale, false);
    assert.deepEqual(prefs.pen, DEFAULT_DRAW_STYLE);
    assert.equal(prefs.trendExtend, "none");
    assert.equal(prefs.indicators.ichimoku.laggingVisible, true);
    assert.equal(prefs.indicators.maVisible, true);
    assert.deepEqual(
      prefs.indicators.ma.map((line) => ({ period: line.period, type: line.type, visible: line.visible })),
      DEFAULT_INDICATORS.ma.map((line) => ({ period: line.period, type: line.type, visible: line.visible })),
    );
    assert.equal(prefs.indicators.book.visible, true);
    assert.equal(prefs.indicators.costBasis.visible, true);
    assert.equal(prefs.indicators.extendedLine.visible, true);
    assert.equal(prefs.indicators.patterns.visible, false);
    assert.equal(prefs.indicators.profile.visible, false);
    assert.equal(prefs.indicators.homily.visible, false);
    assert.equal(prefs.indicators.homily.macd, false);
    assert.equal(prefs.indicators.homily.squeeze, false);
    assert.equal(prefs.indicators.maVisible, true);
    assert.equal(prefs.indicators.ichimoku.visible, true);
    assert.equal(prefs.indicators.profile.opacity, 85);
    assert.equal(prefs.chartMode, "standard");
    assert.equal(prefs.marketSurge.stats, true);
    assert.equal(prefs.marketSurge.pivot, true);
    assert.equal(prefs.legendCollapsed, false);
  });
});

describe("chart prefs round trip", () => {
  it("keeps indicator, ribbon, and chrome choices after a reload", () => {
    const storage = memory();
    const edited = defaultChartPrefs();
    edited.indicators = {
      ...edited.indicators,
      maVisible: true,
      ma: edited.indicators.ma.map((line, index) =>
        index === 0 ? { ...line, color: "#22D3EE", visible: false } : line,
      ),
      ichimoku: { ...edited.indicators.ichimoku, laggingVisible: false, laggingColor: "#FFFFFF" },
      profile: { ...edited.indicators.profile, visible: true, upVisible: false, opacity: 40 },
      book: { visible: false },
      costBasis: { visible: false },
      extendedLine: { visible: false },
      patterns: { visible: true },
    };
    edited.interval = "15m";
    edited.extendedHours = false;
    edited.changeMode = "dollars";
    edited.magnet = true;
    edited.logScale = true;
    edited.pen = { color: "#FBBF24", width: 4, dash: "dashed" };
    edited.trendExtend = "both";
    edited.legendCollapsed = true;
    writeChartPrefs(storage, edited);
    const restored = readChartPrefs(storage);
    assert.equal(storage.box.get(CHART_PREFS_KEY)?.includes("laggingVisible"), true);
    assert.equal(restored.indicators.ichimoku.laggingVisible, false);
    assert.equal(restored.indicators.ichimoku.laggingColor, "#FFFFFF");
    assert.equal(restored.indicators.ichimoku.conversionVisible, true);
    assert.equal(restored.indicators.ma[0]!.visible, false);
    assert.equal(restored.indicators.ma[0]!.color, "#22D3EE");
    assert.equal(restored.indicators.ma[1]!.visible, true);
    assert.equal(restored.indicators.ma[1]!.period, 50);
    assert.equal(restored.indicators.profile.visible, true);
    assert.equal(restored.indicators.profile.upVisible, false);
    assert.equal(restored.indicators.profile.opacity, 40);
    assert.equal(restored.indicators.book.visible, false);
    assert.equal(restored.indicators.costBasis.visible, false);
    assert.equal(restored.indicators.extendedLine.visible, false);
    assert.equal(restored.indicators.patterns.visible, true);
    assert.equal(restored.interval, "15m");
    assert.equal(restored.extendedHours, false);
    assert.equal(restored.changeMode, "dollars");
    assert.equal(restored.magnet, true);
    assert.equal(restored.logScale, true);
    assert.equal(restored.version, 2);
    assert.deepEqual(restored.pen, { color: "#FBBF24", width: 4, dash: "dashed" });
    assert.equal(restored.trendExtend, "both");
    assert.equal(restored.legendCollapsed, true);
  });

  it("defaults a missing log field to linear without resetting the saved ribbon", () => {
    const storage = memory();
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        interval: "60m",
        indicators: {
          ichimoku: { laggingVisible: false },
          ma: [{ period: 20, type: "sma", basis: "day", color: "#112233", width: 2, visible: true }],
        },
      }),
    );
    const restored = readChartPrefs(storage);
    assert.equal(restored.logScale, false);
    assert.equal(restored.version, 2);
    assert.equal(restored.interval, "60m");
    assert.equal(restored.indicators.ichimoku.laggingVisible, false);
    assert.equal(restored.indicators.ma[0]!.color, "#112233");
    assert.equal(restored.indicators.ma.length, 1);
    assert.equal(restored.indicators.book.visible, true);
    assert.equal(restored.indicators.costBasis.visible, true);
    assert.equal(restored.indicators.extendedLine.visible, true);
    assert.equal(restored.indicators.patterns.visible, false);
    assert.equal(restored.indicators.profile.opacity, 85);
    assert.equal(restored.legendCollapsed, false);
  });

  it("keeps a collapsed indicator legend and treats a bad value as expanded", () => {
    const storage = memory();
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        legendCollapsed: true,
      }),
    );
    assert.equal(readChartPrefs(storage).legendCollapsed, true);
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        legendCollapsed: "yes",
      }),
    );
    assert.equal(readChartPrefs(storage).legendCollapsed, false);
  });

  it("keeps a saved volume-profile opacity and clamps a bad value", () => {
    const storage = memory();
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        indicators: { profile: { visible: true, opacity: 55 } },
      }),
    );
    assert.equal(readChartPrefs(storage).indicators.profile.opacity, 55);
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        indicators: { profile: { visible: true, opacity: 3 } },
      }),
    );
    assert.equal(readChartPrefs(storage).indicators.profile.opacity, 10);
  });

  it("drops a bad interval, pen, and extend without clearing the saved ribbon", () => {
    const storage = memory();
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        interval: "30m",
        extendedHours: "nope",
        list: "positions",
        changeMode: "ticks",
        magnet: "yes",
        pen: { color: "red", width: 9, dash: "wavy" },
        trendExtend: "up",
        indicators: { ma: [{ period: 21, type: "ema", color: "#FFFFFF", width: 3, visible: false }] },
      }),
    );
    const restored = readChartPrefs(storage);
    assert.equal(restored.interval, "1d");
    assert.equal(restored.extendedHours, true);
    assert.equal(restored.changeMode, "percent");
    assert.equal(restored.magnet, false);
    assert.deepEqual(restored.pen, DEFAULT_DRAW_STYLE);
    assert.equal(restored.trendExtend, "none");
    assert.equal(restored.indicators.ma.length, 1);
    assert.equal(restored.indicators.ma[0]!.type, "ema");
    assert.equal(restored.indicators.ma[0]!.visible, false);
  });
});

describe("chart prefs migration", () => {
  it("applies the 20D 50D 200D ribbon once and keeps every other saved choice", () => {
    const storage = memory();
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 1,
        interval: "15m",
        extendedHours: false,
        list: "watchlist",
        changeMode: "dollars",
        indicators: {
          ichimoku: { laggingVisible: false },
          ma: [{ period: 100, type: "sma", color: "#FF00FF", width: 2, visible: true }],
        },
      }),
    );
    const once = readChartPrefs(storage);
    assert.equal(once.version, 2);
    assert.equal(once.interval, "15m");
    assert.equal(once.extendedHours, false);
    assert.equal(once.changeMode, "dollars");
    assert.equal(once.indicators.ichimoku.laggingVisible, false);
    assert.deepEqual(
      once.indicators.ma.map((line) => ({ period: line.period, basis: line.basis, visible: line.visible })),
      [
        { period: 20, basis: "day", visible: true },
        { period: 50, basis: "day", visible: true },
        { period: 200, basis: "day", visible: true },
        { period: 200, basis: "week", visible: false },
      ],
    );
    once.indicators.ma[0]!.color = "#112233";
    writeChartPrefs(storage, once);
    const saved = JSON.parse(storage.box.get(CHART_PREFS_KEY)!) as { list?: string };
    assert.equal(saved.list, undefined);
    const twice = readChartPrefs(storage);
    assert.equal(twice.indicators.ma[0]!.color, "#112233");
    assert.equal(twice.indicators.ma[0]!.basis, "day");
    assert.equal(twice.indicators.ichimoku.laggingVisible, false);
    assert.equal(twice.interval, "15m");
  });

  it("folds the older keys into the versioned object", () => {
    const storage = memory();
    storage.setItem(
      INDICATOR_SETTINGS_KEY,
      JSON.stringify({
        ichimoku: { laggingVisible: false },
        ma: [{ period: 20, color: "#22D3EE", visible: false }],
      }),
    );
    storage.setItem(CHART_INTERVAL_STORAGE_KEY, "60m");
    storage.setItem(EXTENDED_HOURS_STORAGE_KEY, "0");
    storage.setItem(CHART_LIST_STORAGE_KEY, "watchlist");
    storage.setItem(CHANGE_MODE_STORAGE_KEY, "dollars");
    storage.setItem("fh.chart.magnet", "1");
    const restored = readChartPrefs(storage);
    assert.equal(restored.indicators.ichimoku.laggingVisible, false);
    assert.equal(restored.indicators.ma[0]!.basis, "day");
    assert.equal(restored.indicators.ma[0]!.visible, true);
    assert.equal(restored.indicators.ma[3]!.basis, "week");
    assert.equal(restored.indicators.ma[3]!.visible, false);
    assert.equal(restored.interval, "60m");
    assert.equal(restored.extendedHours, false);
    assert.equal(restored.changeMode, "dollars");
    assert.equal(restored.magnet, true);
    assert.equal(restored.pen.color, DEFAULT_DRAW_STYLE.color);
  });
});
