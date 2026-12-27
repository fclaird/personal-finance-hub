import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHART_MODES } from "@/lib/charts/chartMode";
import {
  applyChartOverlayView,
  CHART_OVERLAY_VIEWS,
  cycleChartMode,
  cycleChartOverlayView,
  detectChartOverlayView,
} from "@/lib/charts/chartViewCycle";
import { DEFAULT_INDICATORS } from "@/lib/charts/indicatorSettings";

describe("chart mode arrow cycle", () => {
  it("steps Standard → Homily → MarketSurge and wraps forward", () => {
    assert.deepEqual([...CHART_MODES], ["standard", "homily", "marketsurge"]);
    assert.equal(cycleChartMode("standard", 1), "homily");
    assert.equal(cycleChartMode("homily", 1), "marketsurge");
    assert.equal(cycleChartMode("marketsurge", 1), "standard");
  });

  it("steps backward and wraps from Standard to MarketSurge", () => {
    assert.equal(cycleChartMode("standard", -1), "marketsurge");
    assert.equal(cycleChartMode("marketsurge", -1), "homily");
    assert.equal(cycleChartMode("homily", -1), "standard");
  });
});

describe("chart overlay 0-key cycle", () => {
  it("detects the exclusive overlay trio and treats mixed defaults as Off", () => {
    assert.equal(detectChartOverlayView(DEFAULT_INDICATORS), "off");
    assert.equal(detectChartOverlayView(applyChartOverlayView(DEFAULT_INDICATORS, "off")), "off");
    assert.equal(detectChartOverlayView(applyChartOverlayView(DEFAULT_INDICATORS, "ma")), "ma");
    assert.equal(detectChartOverlayView(applyChartOverlayView(DEFAULT_INDICATORS, "ichimoku")), "ichimoku");
  });

  it("applies Off, MA Ribbon, and Ichimoku as exclusive overlays", () => {
    const off = applyChartOverlayView(DEFAULT_INDICATORS, "off");
    assert.equal(off.maVisible, false);
    assert.equal(off.ichimoku.visible, false);
    const ma = applyChartOverlayView(DEFAULT_INDICATORS, "ma");
    assert.equal(ma.maVisible, true);
    assert.equal(ma.ichimoku.visible, false);
    const ichimoku = applyChartOverlayView(DEFAULT_INDICATORS, "ichimoku");
    assert.equal(ichimoku.maVisible, false);
    assert.equal(ichimoku.ichimoku.visible, true);
  });

  it("cycles Overlays off → Ichimoku → MA Ribbon → Overlays off", () => {
    assert.deepEqual([...CHART_OVERLAY_VIEWS], ["off", "ichimoku", "ma"]);
    const fromOff = cycleChartOverlayView(applyChartOverlayView(DEFAULT_INDICATORS, "off"), 1);
    assert.equal(fromOff.view, "ichimoku");
    assert.equal(fromOff.settings.maVisible, false);
    assert.equal(fromOff.settings.ichimoku.visible, true);
    const fromIchimoku = cycleChartOverlayView(fromOff.settings, 1);
    assert.equal(fromIchimoku.view, "ma");
    assert.equal(fromIchimoku.settings.maVisible, true);
    assert.equal(fromIchimoku.settings.ichimoku.visible, false);
    const wrapped = cycleChartOverlayView(fromIchimoku.settings, 1);
    assert.equal(wrapped.view, "off");
    assert.equal(wrapped.settings.maVisible, false);
    assert.equal(wrapped.settings.ichimoku.visible, false);
  });

  it("treats mixed defaults as Off so the first 0 press lands on Ichimoku", () => {
    const first = cycleChartOverlayView(DEFAULT_INDICATORS, 1);
    assert.equal(first.view, "ichimoku");
    assert.equal(first.settings.maVisible, false);
    assert.equal(first.settings.ichimoku.visible, true);
  });
});

