import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bbeRibbon } from "@/lib/charts/homily/bbe";
import {
  atr,
  atrPercentile,
  bbInsideKeltner,
  groupSqueezeZones,
  keltner,
  squeezeBarFlags,
  squeezeZones,
  SQUEEZE_ATR_LOOKBACK,
  SQUEEZE_ATR_PERCENTILE,
  SQUEEZE_MIN_RUN,
} from "@/lib/charts/homily/squeeze";
import { bollinger } from "@/lib/charts/indicators";
import {
  DEFAULT_HOMILY,
  DEFAULT_INDICATORS,
  homilyDrawn,
  sanitizeIndicatorSettings,
} from "@/lib/charts/indicatorSettings";
import { defaultChartPrefs, readChartPrefs, writeChartPrefs, CHART_PREFS_KEY } from "@/lib/charts/chartPrefs";
import type { ChartCandle } from "@/lib/charts/types";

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

function day(i: number): string {
  const date = new Date(Date.UTC(2024, 0, 1 + i));
  return date.toISOString().slice(0, 10);
}

function candle(i: number, close: number, range: number, drift = 0): ChartCandle {
  const open = close - drift;
  return {
    time: day(i),
    open,
    high: Math.max(open, close) + range,
    low: Math.min(open, close) - range,
    close,
    volume: 1_000_000,
  };
}

/** Directional warm-up so BB sits outside KC, then a tight coil that compresses. */
function compressionSeries(warm = 130, coil = 40, trend: "up" | "down" = "up"): ChartCandle[] {
  const bars: ChartCandle[] = [];
  let close = trend === "up" ? 40 : 160;
  for (let i = 0; i < warm; i++) {
    const step = (trend === "up" ? 1.15 : -1.15) + Math.sin(i * 0.9) * 0.35;
    const open = close;
    close = close + step;
    bars.push({
      time: day(i),
      open,
      high: Math.max(open, close) + 0.25,
      low: Math.min(open, close) - 0.25,
      close,
      volume: 1_000_000,
    });
  }
  for (let i = 0; i < coil; i++) {
    const open = close;
    close += trend === "up" ? 0.02 : -0.02;
    bars.push({
      time: day(warm + i),
      open,
      high: Math.max(open, close) + 0.04,
      low: Math.min(open, close) - 0.04,
      close,
      volume: 1_000_000,
    });
  }
  return bars;
}

describe("squeeze detection math", () => {
  it("marks BB inside KC on a compressed coil after a wide warm-up", () => {
    const bars = compressionSeries();
    const flags = squeezeBarFlags(bars);
    const bb = bollinger(
      bars.map((bar) => bar.close),
      20,
      2,
    );
    const kc = keltner(bars);
    const last = bars.length - 1;
    assert.equal(
      bbInsideKeltner(bb.upper[last] ?? null, bb.lower[last] ?? null, kc.upper[last] ?? null, kc.lower[last] ?? null),
      true,
    );
    assert.equal(flags[last]!.bbInsideKc, true);
    assert.equal(flags[last]!.compressed, true);
    assert.equal(flags[80]!.bbInsideKc, false);
  });

  it("marks ATR percentile below 20% after volatility collapses", () => {
    const bars = compressionSeries(120, 30);
    const ranks = atrPercentile(atr(bars, 14), SQUEEZE_ATR_LOOKBACK);
    const last = ranks[ranks.length - 1];
    assert.ok(last != null, "ATR percentile should be ready after the lookback");
    assert.ok(last < SQUEEZE_ATR_PERCENTILE, `ATR percentile ${last} should sit under 20%`);
    assert.equal(squeezeBarFlags(bars)[bars.length - 1]!.atrQuiet, true);
  });

  it("groups contiguous qualifying bars and drops runs shorter than the minimum", () => {
    const bars = Array.from({ length: 10 }, (_, i) => candle(i, 20 + i * 0.1, 0.4));
    const ribbon = bars.map((_, i) => ({
      fast: 20,
      mid1: 20,
      mid2: 20,
      slow: 19.5,
      bull: i < 6,
    }));
    const short = [false, true, true, false, false, false, false, false, false, false];
    assert.deepEqual(groupSqueezeZones(bars, short, ribbon, SQUEEZE_MIN_RUN), []);
    const long = [false, true, true, true, true, false, true, true, true, false];
    const zones = groupSqueezeZones(bars, long, ribbon, SQUEEZE_MIN_RUN);
    assert.equal(zones.length, 2);
    assert.equal(zones[0]!.startTime, bars[1]!.time);
    assert.equal(zones[0]!.endTime, bars[4]!.time);
    assert.equal(zones[0]!.ribbon, "red");
    assert.equal(zones[0]!.low, Math.min(...bars.slice(1, 5).map((bar) => bar.low)));
    assert.equal(zones[0]!.high, Math.max(...bars.slice(1, 5).map((bar) => bar.high)));
    assert.equal(zones[1]!.startTime, bars[6]!.time);
    assert.equal(zones[1]!.endTime, bars[8]!.time);
    assert.equal(zones[1]!.ribbon, "blue");
  });

  it("returns no zones for empty or short series", () => {
    assert.deepEqual(squeezeZones([]), []);
    assert.deepEqual(squeezeZones(compressionSeries(8, 4)), []);
    assert.deepEqual(squeezeBarFlags([]), []);
  });

  it("emits grouped zones on a compressed series and records the BBE ribbon bias", () => {
    const up = squeezeZones(compressionSeries(130, 40, "up"));
    const down = squeezeZones(compressionSeries(130, 40, "down"));
    assert.ok(up.length >= 1, "uptrend coil should produce at least one squeeze zone");
    assert.ok(down.length >= 1, "downtrend coil should produce at least one squeeze zone");
    for (const zone of [...up, ...down]) {
      assert.ok(zone.high >= zone.low);
      assert.ok(zone.ribbon === "red" || zone.ribbon === "blue");
    }
    const upRibbon = bbeRibbon(compressionSeries(130, 40, "up"));
    const downRibbon = bbeRibbon(compressionSeries(130, 40, "down"));
    assert.equal(upRibbon[upRibbon.length - 1]!.bull, true);
    assert.equal(downRibbon[downRibbon.length - 1]!.bull, false);
    assert.equal(up[up.length - 1]!.ribbon, "red");
    assert.equal(down[down.length - 1]!.ribbon, "blue");
    assert.ok(up[up.length - 1]!.high - up[up.length - 1]!.low < 4, "coil zone should stay tight");
  });
});

describe("squeeze prefs", () => {
  it("defaults Squeeze / Exhaustion Zone off on fresh prefs and when the Homily master is off", () => {
    assert.equal(DEFAULT_HOMILY.squeeze, false);
    assert.equal(DEFAULT_INDICATORS.homily.squeeze, false);
    assert.equal(DEFAULT_INDICATORS.homily.visible, false);
    const drawn = homilyDrawn(DEFAULT_INDICATORS);
    assert.equal(drawn.squeeze, false);
    const masterOff = sanitizeIndicatorSettings({
      homily: { ...DEFAULT_HOMILY, visible: false, squeeze: true, macd: true },
    });
    assert.equal(masterOff.homily.squeeze, true);
    assert.equal(homilyDrawn({ ...DEFAULT_INDICATORS, homily: masterOff.homily }).squeeze, false);
  });

  it("keeps older Homily prefs compatible and persists the squeeze toggle", () => {
    const storage = memory();
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        interval: "1d",
        indicators: {
          maVisible: true,
          homily: { visible: true, macd: true, bbe: true },
        },
      }),
    );
    const restored = readChartPrefs(storage);
    assert.equal(restored.indicators.homily.visible, true);
    assert.equal(restored.indicators.homily.macd, true);
    assert.equal(restored.indicators.homily.squeeze, false);
    assert.equal(restored.indicators.ma[0]!.period, 20);
    const edited = defaultChartPrefs();
    edited.indicators = sanitizeIndicatorSettings({
      ...edited.indicators,
      homily: { ...DEFAULT_HOMILY, visible: true, squeeze: true },
    });
    writeChartPrefs(storage, edited);
    const again = readChartPrefs(storage);
    assert.equal(again.indicators.homily.visible, true);
    assert.equal(again.indicators.homily.squeeze, true);
    assert.equal(again.indicators.homily.macd, false);
    assert.equal(again.version, 2);
  });
});
