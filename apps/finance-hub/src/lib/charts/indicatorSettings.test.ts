import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_INDICATORS,
  INDICATOR_SETTINGS_KEY,
  indicatorVisibility,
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
});
