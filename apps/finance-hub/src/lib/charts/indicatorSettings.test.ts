import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_INDICATORS,
  INDICATOR_SETTINGS_KEY,
  MAX_MA_LINES,
  indicatorVisibility,
  maLineLabel,
  readIndicatorSettings,
  resetIndicator,
  sanitizeIndicatorSettings,
  writeIndicatorSettings,
} from "@/lib/charts/indicatorSettings";
import { ICHIMOKU_LAGGING } from "@/lib/charts/palette";

function memoryStorage() {
  const box = new Map<string, string>();
  return {
    getItem: (key: string) => box.get(key) ?? null,
    setItem: (key: string, value: string) => {
      box.set(key, value);
    },
  };
}

describe("indicator settings persistence", () => {
  it("stores a hidden lagging span and restores it after a reload", () => {
    const storage = memoryStorage();
    const hidden = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      ichimoku: { ...DEFAULT_INDICATORS.ichimoku, laggingVisible: false, laggingWidth: 4 },
    });
    writeIndicatorSettings(storage, hidden);
    const restored = readIndicatorSettings(storage);
    assert.equal(storage.getItem(INDICATOR_SETTINGS_KEY)?.includes("laggingVisible"), true);
    assert.equal(restored.ichimoku.laggingVisible, false);
    assert.equal(restored.ichimoku.laggingWidth, 4);
    assert.equal(restored.ichimoku.conversionVisible, true);
    assert.equal(restored.ichimoku.cloudVisible, true);
    assert.equal(restored.ma[0]!.visible, true);
  });

  it("keeps older saves that had one shared width and no per-line flags", () => {
    const restored = sanitizeIndicatorSettings({
      ichimoku: { visible: true, width: 3, conversion: 9 },
      bb: { visible: true, color: "#FFC107", width: 1 },
    });
    assert.equal(restored.ichimoku.laggingVisible, true);
    assert.equal(restored.ichimoku.laggingWidth, 3);
    assert.equal(restored.ichimoku.conversionWidth, 3);
    assert.equal(restored.bb.upVisible, true);
    assert.equal(restored.bb.upColor, "#FFC107");
    assert.equal(restored.bb.loWidth, 1);
    assert.equal(restored.bb.fillVisible, true);
  });

  it("resets one indicator without clearing the others", () => {
    const storage = memoryStorage();
    const edited = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      ichimoku: { ...DEFAULT_INDICATORS.ichimoku, laggingVisible: false, conversion: 12 },
      bb: { ...DEFAULT_INDICATORS.bb, visible: true, period: 30 },
    });
    const reset = resetIndicator(edited, "ichimoku");
    writeIndicatorSettings(storage, reset);
    const restored = readIndicatorSettings(storage);
    assert.equal(restored.ichimoku.laggingVisible, true);
    assert.equal(restored.ichimoku.conversion, 9);
    assert.equal(restored.ichimoku.laggingColor, ICHIMOKU_LAGGING);
    assert.equal(restored.bb.visible, true);
    assert.equal(restored.bb.period, 30);
  });
});

describe("indicator settings application", () => {
  it("hides the lagging span while the other Ichimoku parts stay drawn", () => {
    const settings = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      ichimoku: { ...DEFAULT_INDICATORS.ichimoku, laggingVisible: false },
    });
    const drawn = indicatorVisibility(settings);
    assert.equal(drawn.lagging, false);
    assert.equal(drawn.conversion, true);
    assert.equal(drawn.base, true);
    assert.equal(drawn.spanA, true);
    assert.equal(drawn.spanB, true);
    assert.equal(drawn.cloud, true);
  });

  it("hides every Ichimoku part when the indicator itself is off", () => {
    const settings = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      ichimoku: { ...DEFAULT_INDICATORS.ichimoku, visible: false, laggingVisible: true },
    });
    const drawn = indicatorVisibility(settings);
    assert.equal(drawn.conversion, false);
    assert.equal(drawn.lagging, false);
    assert.equal(drawn.cloud, false);
  });

  it("applies per-line visibility for Bollinger, the support band, volume, and profile", () => {
    const settings = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      bb: { ...DEFAULT_INDICATORS.bb, visible: true, upVisible: false, fillVisible: false },
      bmsb: { ...DEFAULT_INDICATORS.bmsb, visible: true, emaVisible: false },
      volume: { ...DEFAULT_INDICATORS.volume, visible: true, downVisible: false },
      profile: { ...DEFAULT_INDICATORS.profile, visible: true, upVisible: false },
    });
    const drawn = indicatorVisibility(settings);
    assert.equal(drawn.bbMid, true);
    assert.equal(drawn.bbUp, false);
    assert.equal(drawn.bbFill, false);
    assert.equal(drawn.bmsbSma, true);
    assert.equal(drawn.bmsbEma, false);
    assert.equal(drawn.bmsbFill, true);
    assert.equal(drawn.volumeUp, true);
    assert.equal(drawn.volumeDown, false);
    assert.equal(drawn.profileUp, false);
    assert.equal(drawn.profileDown, true);
  });

  it("defaults a missing volume-profile opacity and clamps a saved value", () => {
    const missing = sanitizeIndicatorSettings({
      profile: { visible: true, up: "#089981", down: "#F23645" },
    });
    assert.equal(missing.profile.opacity, 85);
    assert.equal(missing.profile.visible, true);
    const low = sanitizeIndicatorSettings({ profile: { ...DEFAULT_INDICATORS.profile, opacity: 4 } });
    const high = sanitizeIndicatorSettings({ profile: { ...DEFAULT_INDICATORS.profile, opacity: 140 } });
    const kept = sanitizeIndicatorSettings({ profile: { ...DEFAULT_INDICATORS.profile, opacity: 42 } });
    assert.equal(low.profile.opacity, 10);
    assert.equal(high.profile.opacity, 100);
    assert.equal(kept.profile.opacity, 42);
  });

  it("defaults Patterns off and restores a saved Patterns toggle", () => {
    assert.equal(DEFAULT_INDICATORS.patterns.visible, false);
    assert.equal(sanitizeIndicatorSettings({}).patterns.visible, false);
    const storage = memoryStorage();
    writeIndicatorSettings(
      storage,
      sanitizeIndicatorSettings({
        ...DEFAULT_INDICATORS,
        patterns: { visible: true },
      }),
    );
    assert.equal(readIndicatorSettings(storage).patterns.visible, true);
    assert.equal(indicatorVisibility(readIndicatorSettings(storage)).patterns, true);
  });

  it("stores volume-profile opacity and restores it after a reload", () => {
    const storage = memoryStorage();
    writeIndicatorSettings(
      storage,
      sanitizeIndicatorSettings({
        ...DEFAULT_INDICATORS,
        profile: { ...DEFAULT_INDICATORS.profile, visible: true, opacity: 35 },
      }),
    );
    const restored = readIndicatorSettings(storage);
    assert.equal(restored.profile.visible, true);
    assert.equal(restored.profile.opacity, 35);
  });
});

describe("moving-average ribbon", () => {
  it("defaults to 20D 50D 200D on and a 200W line off", () => {
    assert.equal(DEFAULT_INDICATORS.maVisible, true);
    assert.deepEqual(
      DEFAULT_INDICATORS.ma.map((line) => ({ period: line.period, type: line.type, basis: line.basis, visible: line.visible })),
      [
        { period: 20, type: "sma", basis: "day", visible: true },
        { period: 50, type: "sma", basis: "day", visible: true },
        { period: 200, type: "sma", basis: "day", visible: true },
        { period: 200, type: "sma", basis: "week", visible: false },
      ],
    );
    assert.equal(
      DEFAULT_INDICATORS.ma.filter((line) => line.visible).map((line) => maLineLabel(line)).join(" "),
      "20D 50D 200D",
    );
    assert.equal(maLineLabel(DEFAULT_INDICATORS.ma[3]!), "200W");
  });

  it("persists an edited ribbon and restores it", () => {
    const storage = memoryStorage();
    const edited = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      maVisible: false,
      ma: [
        { period: 9, type: "ema", color: "#22D3EE", width: 3, visible: false },
        { period: 21, type: "sma", color: "#FBBF24", width: 1, visible: true },
      ],
    });
    writeIndicatorSettings(storage, edited);
    const restored = readIndicatorSettings(storage);
    assert.equal(restored.maVisible, false);
    assert.equal(restored.ma.length, 2);
    assert.equal(restored.ma[0]!.type, "ema");
    assert.equal(restored.ma[0]!.period, 9);
    assert.equal(restored.ma[0]!.color, "#22D3EE");
    assert.equal(restored.ma[0]!.width, 3);
    assert.equal(restored.ma[0]!.visible, false);
    assert.equal(restored.ma[1]!.type, "sma");
    assert.equal(restored.ma[1]!.period, 21);
    assert.equal(restored.ichimoku.visible, true);
  });

  it("keeps an older four-line save that had no type and no group flag", () => {
    const restored = sanitizeIndicatorSettings({
      ma: [
        { period: 20, color: "#FFFFFF", width: 2, visible: true },
        { period: 50, color: "#2962FF", width: 2, visible: false },
        { period: 100, color: "#F23645", width: 2, visible: true },
        { period: 200, color: "#F23645", width: 2, visible: true },
      ],
    });
    assert.equal(restored.maVisible, true);
    assert.deepEqual(
      restored.ma.map((line) => line.type),
      ["sma", "sma", "sma", "sma"],
    );
    assert.equal(restored.ma[1]!.visible, false);
    assert.equal(restored.ma[1]!.period, 50);
  });

  it("rejects a bad type, period, and color, and drops lines past the cap", () => {
    const noisy = Array.from({ length: MAX_MA_LINES + 3 }, (_, i) => ({
      period: i === 0 ? 0 : 1000,
      type: i === 1 ? "wma" : "ema",
      color: "red",
      visible: "yes",
    }));
    const restored = sanitizeIndicatorSettings({ ma: noisy, maVisible: "off" });
    assert.equal(restored.ma.length, MAX_MA_LINES);
    assert.equal(restored.maVisible, true);
    assert.equal(restored.ma[0]!.period, 1);
    assert.equal(restored.ma[0]!.type, "ema");
    assert.equal(restored.ma[0]!.color, DEFAULT_INDICATORS.ma[0]!.color);
    assert.equal(restored.ma[0]!.visible, true);
    assert.equal(restored.ma[1]!.period, 400);
    assert.equal(restored.ma[1]!.type, "sma");
    assert.equal(restored.ma[2]!.type, "ema");
  });

  it("treats a missing ribbon as the default and an empty list as no lines", () => {
    const missing = sanitizeIndicatorSettings({ bb: { visible: true } });
    assert.deepEqual(
      missing.ma.map((line) => line.period),
      [20, 50, 200, 200],
    );
    const empty = sanitizeIndicatorSettings({ ma: [] });
    assert.deepEqual(empty.ma, []);
    assert.equal(empty.maVisible, true);
  });

  it("hides every line from the group toggle and still honors a hidden line", () => {
    const hiddenGroup = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      maVisible: false,
      ma: DEFAULT_INDICATORS.ma.map((line) => ({ ...line, visible: true })),
    });
    assert.deepEqual(indicatorVisibility(hiddenGroup).ma, [false, false, false, false]);
    const hiddenLine = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      ma: DEFAULT_INDICATORS.ma.map((line, index) => ({ ...line, visible: index !== 1 })),
    });
    assert.deepEqual(indicatorVisibility(hiddenLine).ma, [true, false, true, true]);
  });

  it("resets the ribbon without clearing the other indicators", () => {
    const edited = sanitizeIndicatorSettings({
      ...DEFAULT_INDICATORS,
      maVisible: false,
      ma: [{ period: 8, type: "ema", color: "#22D3EE", width: 4, visible: false }],
      bb: { ...DEFAULT_INDICATORS.bb, visible: true, period: 30 },
    });
    const reset = resetIndicator(edited, "ma");
    assert.equal(reset.maVisible, true);
    assert.deepEqual(
      reset.ma.map((line) => ({ period: line.period, basis: line.basis, visible: line.visible })),
      [
        { period: 20, basis: "day", visible: true },
        { period: 50, basis: "day", visible: true },
        { period: 200, basis: "day", visible: true },
        { period: 200, basis: "week", visible: false },
      ],
    );
    assert.equal(reset.ma[0]!.type, "sma");
    assert.equal(reset.bb.visible, true);
    assert.equal(reset.bb.period, 30);
  });
});
