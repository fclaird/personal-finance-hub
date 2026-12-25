import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bbeRibbon, gcandColors, kdj } from "@/lib/charts/homily/bbe";
import { cyqAt, CYQ_BINS, CYQ_WINDOW } from "@/lib/charts/homily/cyq";
import { PLTR_MONTHLY } from "@/lib/charts/homily/fixtures/pltrMonthly";
import { floatSharesFromFundamentals } from "@/lib/charts/homily/floatShares";
import { hvnRays } from "@/lib/charts/homily/hvn";
import { macd } from "@/lib/charts/homily/macd";
import { linregForecast, tdxEma, tdxSma } from "@/lib/charts/homily/math";
import { mcdxFromCyq, mcdxRsi } from "@/lib/charts/homily/mcdx";
import {
  RSI_OVERBOUGHT_HIGH,
  RSI_OVERBOUGHT_LOW,
  RSI_OVERSOLD_HIGH,
  RSI_OVERSOLD_LOW,
  TRIPLE_RSI_PERIODS,
  tripleRsi,
  wilderRsi,
} from "@/lib/charts/homily/rsi";
import { computeHomilySuite } from "@/lib/charts/homily/suite";
import { TE_PERIODS, trendExpert } from "@/lib/charts/homily/te";
import { ema } from "@/lib/charts/indicators";
import {
  DEFAULT_HOMILY,
  DEFAULT_INDICATORS,
  homilyDrawn,
  sanitizeIndicatorSettings,
} from "@/lib/charts/indicatorSettings";
import { defaultChartPrefs, readChartPrefs, writeChartPrefs, CHART_PREFS_KEY } from "@/lib/charts/chartPrefs";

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

function closes(n: number, start = 10, step = 0.4): number[] {
  return Array.from({ length: n }, (_, i) => start + i * step);
}

function barsFromCloses(values: readonly number[]) {
  return values.map((close, i) => ({
    time: `2024-01-${String((i % 28) + 1).padStart(2, "0")}`,
    open: close - 0.2,
    high: close + 0.5,
    low: close - 0.6,
    close,
    volume: 1_000_000 + i * 1000,
  }));
}

describe("homily math", () => {
  it("seeds TDX EMA with the first value", () => {
    const out = tdxEma([10, 12, 11], 3);
    assert.equal(out[0], 10);
    assert.ok(Math.abs((out[1] ?? 0) - (2 * 12 + 2 * 10) / 4) < 1e-12);
  });

  it("applies TDX SMA(X,3,1)", () => {
    const out = tdxSma([30, 60, 90], 3, 1);
    assert.equal(out[0], 30);
    assert.equal(out[1], (1 * 60 + 2 * 30) / 3);
    assert.equal(out[2], (1 * 90 + 2 * out[1]!) / 3);
  });

  it("forecasts a straight line at the current bar", () => {
    const out = linregForecast([1, 2, 3, 4, 5, 6], 6);
    assert.ok(Math.abs((out[5] ?? 0) - 6) < 1e-12);
  });
});

describe("MACD 12 26 9", () => {
  it("matches EMA DIF, DEA, and the 2x histogram", () => {
    const values = closes(80, 20, 0.15);
    const rows = macd(values);
    const fast = ema(values, 12);
    const slow = ema(values, 26);
    const last = rows.length - 1;
    assert.ok(rows[last]!.dif != null && rows[last]!.dea != null && rows[last]!.hist != null);
    assert.ok(Math.abs(rows[last]!.dif! - (fast[last]! - slow[last]!)) < 1e-12);
    assert.ok(Math.abs(rows[last]!.hist! - 2 * (rows[last]!.dif! - rows[last]!.dea!)) < 1e-12);
    assert.equal(rows[24]!.dif, null);
    assert.ok(rows[25]!.dif != null);
  });
});

describe("3-Set RSI", () => {
  it("returns Wilder RSI on 6, 12, and 24 with Homily oversold and overbought bands", () => {
    const values = closes(60, 10, 0.3);
    const triple = tripleRsi(values);
    assert.deepEqual([...TRIPLE_RSI_PERIODS], [6, 12, 24]);
    assert.deepEqual(triple.rsi6, wilderRsi(values, 6));
    assert.deepEqual(triple.rsi12, wilderRsi(values, 12));
    assert.deepEqual(triple.rsi24, wilderRsi(values, 24));
    assert.equal(triple.rsi6[5], null);
    assert.ok((triple.rsi6[6] ?? 0) > 50);
    assert.equal(RSI_OVERSOLD_LOW, 20);
    assert.equal(RSI_OVERSOLD_HIGH, 30);
    assert.equal(RSI_OVERBOUGHT_LOW, 80);
    assert.equal(RSI_OVERBOUGHT_HIGH, 95);
  });

  it("prints 100 when every change is a gain", () => {
    const rsi = wilderRsi([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 9);
    assert.equal(rsi[9], 100);
  });
});

describe("MCDX RSI mode", () => {
  it("clamps Banker and Hot Money onto a 0-100 scale", () => {
    const up = mcdxRsi(closes(80, 10, 1));
    const last = up[up.length - 1]!;
    assert.equal(last.retailer, 100);
    assert.ok(last.banker != null && last.banker >= 0 && last.banker <= 100);
    assert.ok(last.hotMoney != null && last.hotMoney >= 0 && last.hotMoney <= 100);
    const flat = mcdxRsi(Array.from({ length: 80 }, () => 10));
    const mid = flat[flat.length - 1]!;
    assert.equal(mid.banker, 0);
    assert.ok((mid.hotMoney ?? 0) >= 0);
  });
});

describe("Trend Expert", () => {
  it("builds seven FORCAST(6) lines and a TOWERC series", () => {
    const bars = barsFromCloses(closes(90, 12, 0.2));
    const te = trendExpert(bars);
    assert.equal(te.lines.length, 7);
    assert.deepEqual(
      TE_PERIODS.map((row) => [...row]),
      [
        [3, 6, 9],
        [5, 10, 20],
        [7, 14, 28],
        [9, 18, 36],
        [11, 22, 44],
        [13, 26, 52],
        [21, 34, 68],
      ],
    );
    assert.ok(te.lines[0]!.values[10] != null);
    assert.ok(te.tower[10] != null);
    const rising = te.lines[0]!.rising[20];
    assert.equal(typeof rising, "boolean");
  });
});

describe("BBE ribbon and GCAND", () => {
  it("marks the ribbon bullish when the fast forecast is at least the slow forecast", () => {
    const bars = barsFromCloses(closes(40, 10, 0.5));
    const ribbon = bbeRibbon(bars);
    const last = ribbon[ribbon.length - 1]!;
    assert.ok(last.fast != null && last.slow != null);
    assert.equal(last.bull, last.fast >= last.slow);
  });

  it("colors GCAND candles from KDJ J crossing 50", () => {
    const bars = barsFromCloses([
      10, 10.2, 10.1, 9.8, 9.5, 9.2, 9.0, 8.8, 8.7, 8.9, 9.4, 10.2, 11.0, 11.4, 11.1, 10.4, 9.6, 9.1, 8.8, 8.6,
    ]);
    const series = kdj(bars);
    const colors = gcandColors(bars);
    assert.equal(series.length, bars.length);
    const ready = colors.findIndex((color) => color != null);
    assert.ok(ready >= 8);
    for (let i = ready + 1; i < colors.length; i++) {
      const j = series[i]!.j;
      const prev = series[i - 1]!.j;
      if (j == null || prev == null) continue;
      if (prev < 50 && j >= 50) assert.equal(colors[i], "turnUp");
      else if (prev > 50 && j <= 50) assert.equal(colors[i], "turnDown");
      else if (j >= 50) assert.equal(colors[i], "bull");
      else assert.equal(colors[i], "bear");
    }
  });
});

describe("CYQ engine", () => {
  it("uses 150 bins, decays by turnover, and falls back when float is missing", () => {
    const bars = barsFromCloses(closes(30, 10, 0.1));
    const withFloat = cyqAt(bars, bars.length - 1, 50_000_000);
    const fallback = cyqAt(bars, bars.length - 1, null);
    assert.ok(withFloat && fallback);
    assert.equal(withFloat.bins.length, CYQ_BINS);
    assert.equal(CYQ_WINDOW, 210);
    assert.equal(withFloat.usedFloat, true);
    assert.equal(fallback.usedFloat, false);
    assert.ok(withFloat.profitPct >= 0 && withFloat.profitPct <= 100);
    assert.ok(Math.abs(withFloat.profitPct + withFloat.hungPct - 100) < 1e-9);
    const chips = mcdxFromCyq([withFloat]);
    const row = chips[0]!;
    assert.ok(row.pchips != null && row.lchips != null && row.fchips != null);
    assert.ok(Math.abs(row.pchips + row.lchips + row.fchips - 100) < 1e-6);
  });

  it("finds HVN peaks on the chip histogram", () => {
    const bars = barsFromCloses(closes(40, 20, 0.05));
    const snap = cyqAt(bars, bars.length - 1, 20_000_000);
    const rays = hvnRays(snap, 4);
    assert.ok(rays.length >= 1);
    assert.ok(rays[0]!.price > 0);
  });

  it("reads float first and shares outstanding second", () => {
    assert.deepEqual(floatSharesFromFundamentals({ floatShares: 12, sharesOutstanding: 20 }), { shares: 12, source: "float" });
    assert.deepEqual(floatSharesFromFundamentals({ fundamental: { sharesOutstanding: 50_000_000 } }), {
      shares: 50_000_000,
      source: "outstanding",
    });
    assert.deepEqual(floatSharesFromFundamentals({}), { shares: null, source: null });
  });
});

describe("Homily prefs", () => {
  it("defaults the suite off and leaves the SMA ribbon and Ichimoku alone", () => {
    assert.deepEqual(DEFAULT_INDICATORS.homily, DEFAULT_HOMILY);
    assert.equal(DEFAULT_INDICATORS.homily.visible, false);
    assert.equal(DEFAULT_INDICATORS.maVisible, true);
    assert.equal(DEFAULT_INDICATORS.ichimoku.visible, true);
    assert.deepEqual(
      DEFAULT_INDICATORS.ma.map((line) => ({ period: line.period, visible: line.visible })),
      [
        { period: 20, visible: true },
        { period: 50, visible: true },
        { period: 200, visible: true },
        { period: 200, visible: false },
      ],
    );
    const drawn = homilyDrawn(DEFAULT_INDICATORS);
    assert.equal(drawn.any, false);
  });

  it("keeps older saved prefs working and stores Homily toggles", () => {
    const storage = memory();
    storage.setItem(
      CHART_PREFS_KEY,
      JSON.stringify({
        version: 2,
        interval: "1d",
        indicators: {
          maVisible: true,
          ichimoku: { visible: true, laggingVisible: false },
        },
      }),
    );
    const restored = readChartPrefs(storage);
    assert.equal(restored.indicators.homily.visible, false);
    assert.equal(restored.indicators.homily.macd, false);
    assert.equal(restored.indicators.ichimoku.laggingVisible, false);
    assert.equal(restored.indicators.ma[0]!.period, 20);
    const edited = defaultChartPrefs();
    edited.indicators = sanitizeIndicatorSettings({
      ...edited.indicators,
      homily: { ...DEFAULT_HOMILY, visible: true, macd: true, mcdxMode: "cyq" },
    });
    writeChartPrefs(storage, edited);
    const again = readChartPrefs(storage);
    assert.equal(again.indicators.homily.visible, true);
    assert.equal(again.indicators.homily.macd, true);
    assert.equal(again.indicators.homily.mcdxMode, "cyq");
    assert.equal(again.indicators.homily.rsi, false);
    assert.equal(again.version, 2);
  });
});

describe("PLTR monthly calibration", () => {
  it("matches the Homily monthly trajectory checks from 2020 through Dec 2026", () => {
    assert.equal(PLTR_MONTHLY[0]!.time, "2020-09-01");
    assert.equal(PLTR_MONTHLY[PLTR_MONTHLY.length - 1]!.time, "2026-12-01");
    assert.equal(PLTR_MONTHLY[PLTR_MONTHLY.length - 1]!.close, 204.26);

    const suite = computeHomilySuite(
      PLTR_MONTHLY,
      { macd: true, rsi: true, mcdx: true, te: true, bbe: true, gcand: true, cyq: true, hvn: true, squeeze: false, mcdxMode: "cyq" },
      null,
    );
    const ribbon = suite.ribbon!;
    const byTime = new Map(PLTR_MONTHLY.map((bar, i) => [String(bar.time), ribbon[i]!]));
    for (const time of ["2022-05-01", "2022-12-01", "2023-01-01", "2023-04-01"]) {
      assert.equal(byTime.get(time)?.bull, false, `${time} ribbon should stay blue through the $6-$7 bottom`);
    }
    for (const time of ["2024-02-01", "2024-12-01", "2025-06-01", "2025-10-01"]) {
      assert.equal(byTime.get(time)?.bull, true, `${time} ribbon should stay red through the 2024-2025 uptrend`);
    }
    const last = suite.cyq!;
    const chips = suite.mcdxCyq![suite.mcdxCyq!.length - 1]!;
    assert.ok(last.profitPct > 95, `CYQ Profit % ${last.profitPct} should sit near 100 at the highs`);
    assert.ok((chips.pchips ?? 0) > 90, `MCDX PCHIPS ${chips.pchips} should sit near 98 at the $204 close`);
    assert.ok(Math.abs((chips.pchips ?? 0) + (chips.lchips ?? 0) + (chips.fchips ?? 0) - 100) < 1e-6);
    assert.ok(suite.hvn.length >= 1);
  });
});
