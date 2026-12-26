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

describe("chart overlay arrow cycle", () => {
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

  it("cycles Off → MA Ribbon → Ichimoku with wrap-around", () => {
    assert.deepEqual([...CHART_OVERLAY_VIEWS], ["off", "ma", "ichimoku"]);
    const fromOff = cycleChartOverlayView(applyChartOverlayView(DEFAULT_INDICATORS, "off"), 1);
    assert.equal(fromOff.view, "ma");
    const fromMa = cycleChartOverlayView(fromOff.settings, 1);
    assert.equal(fromMa.view, "ichimoku");
    const wrapped = cycleChartOverlayView(fromMa.settings, 1);
    assert.equal(wrapped.view, "off");
    assert.equal(wrapped.settings.maVisible, false);
    assert.equal(wrapped.settings.ichimoku.visible, false);
  });

  it("cycles backward from Off to Ichimoku", () => {
    const back = cycleChartOverlayView(applyChartOverlayView(DEFAULT_INDICATORS, "off"), -1);
    assert.equal(back.view, "ichimoku");
    assert.equal(back.settings.maVisible, false);
    assert.equal(back.settings.ichimoku.visible, true);
    const toMa = cycleChartOverlayView(back.settings, -1);
    assert.equal(toMa.view, "ma");
  });
});
