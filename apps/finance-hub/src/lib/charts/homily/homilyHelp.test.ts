import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { HOMILY_HELP, HOMILY_HELP_IDS, homilyHelpEntry } from "@/lib/charts/homily/homilyHelp";
import {
  enableFullHomilySuite,
  homilyAnyPartOn,
  patchHomilySettings,
  toggleHomilyMaster,
} from "@/lib/charts/homily/homilyToggles";
import { DEFAULT_HOMILY } from "@/lib/charts/indicatorSettings";
import { placeHomilyHelpPopup } from "@/app/components/tvchart/HomilyHelpPopup";

describe("Homily help copy", () => {
  it("covers every Homily menu item with a title, placement, summary, legend, and signals", () => {
    assert.deepEqual(
      [...HOMILY_HELP_IDS],
      ["suite", "macd", "rsi", "mcdx", "mcdxMode", "te", "bbe", "gcand", "cyq", "hvn", "squeeze", "fullSuite"],
    );
    for (const id of HOMILY_HELP_IDS) {
      const entry = homilyHelpEntry(id);
      assert.equal(entry.id, id);
      assert.ok(entry.title.trim().length > 0, `${id} title`);
      assert.ok(entry.placement.trim().length > 0, `${id} placement`);
      assert.ok(entry.params.trim().length > 0, `${id} params`);
      assert.ok(entry.summary.trim().length > 0, `${id} summary`);
      assert.ok(entry.legend.length > 0, `${id} legend`);
      for (const swatch of entry.legend) {
        assert.ok(swatch.color.trim().length > 0, `${id} swatch color`);
        assert.ok(swatch.label.trim().length > 0, `${id} swatch label`);
      }
      assert.ok(entry.signals.length >= 2, `${id} signals`);
      for (const signal of entry.signals) assert.ok(signal.trim().length > 0, `${id} signal text`);
      assert.equal(HOMILY_HELP[id], entry);
    }
    const squeeze = homilyHelpEntry("squeeze");
    assert.equal(squeeze.title, "Volatility Hole");
    assert.equal(squeeze.subtitle, "#1 Primary Signal");
    assert.match(squeeze.summary, /#1 primary buy\/sell signal/);
    assert.match(squeeze.note, /proprietary Volatility Hole/);
  });

  it("folds the Dec 2 Homily guide into every panel pop-up", () => {
    const suite = homilyHelpEntry("suite");
    assert.match(suite.subtitle ?? "", /#1 Primary Signal/);
    assert.match(suite.summary, /Volatility Hole is the #1 primary buy\/sell signal/);

    const hole = homilyHelpEntry("squeeze");
    assert.match(hole.signals.join(" "), /most reliable buy and sell signals/);

    const bars = homilyHelpEntry("hvn");
    assert.match(bars.signals.join(" "), /Price above the momentum bar/);
    assert.match(bars.signals.join(" "), /Price below the momentum bar/);

    const candles = homilyHelpEntry("gcand");
    assert.match(candles.signals.join(" "), /Red candle/);
    assert.match(candles.signals.join(" "), /Yellow candle/);
    assert.match(candles.signals.join(" "), /Dark blue candle/);
    assert.match(candles.signals.join(" "), /Light blue candle/);

    const ribbons = homilyHelpEntry("bbe");
    assert.match(ribbons.signals.join(" "), /both red and yellow candles/);
    assert.match(ribbons.signals.join(" "), /Volatility Hole and momentum bars first/);

    const te = homilyHelpEntry("te");
    assert.equal(te.subtitle, "Secondary context — weigh Volatility Hole first");
    assert.match(te.signals.join(" "), /Red bars = Bullish sentiment/);
    assert.match(te.signals.join(" "), /Green bars = Bearish sentiment/);
    assert.match(te.signals.join(" "), /Purple line = Mid-term uptrend line/);
    assert.match(te.signals.join(" "), /Green line = Mid-term downtrend line/);

    const whales = homilyHelpEntry("mcdx");
    assert.equal(whales.subtitle, "Secondary context — weigh Volatility Hole first");
    assert.match(whales.signals.join(" "), /25% or above → Whales start to show signs of life \(early interest building\)/);
    assert.match(whales.signals.join(" "), /50% → Stock starts to gain more momentum/);
    assert.match(whales.signals.join(" "), /75%\+ → Strong surge potential\. Don't chase/);
    assert.match(whales.signals.join(" "), /90% → Potential signs of topping out soon\. Start to lock in profits/);
    assert.match(whales.signals.join(" "), /Yellow bars = daily traders \(generally ignore\)/);

    const macd = homilyHelpEntry("macd");
    assert.equal(macd.subtitle, "Secondary context — weigh Volatility Hole first");
    assert.match(macd.signals.join(" "), /MACD below zero/);
    assert.match(macd.signals.join(" "), /MACD above zero/);
    assert.match(macd.signals.join(" "), /cross and curl up/);
    assert.match(macd.signals.join(" "), /cross and curl down/);

    const rsi = homilyHelpEntry("rsi");
    assert.equal(rsi.title, "3-Set RSI");
    assert.equal(rsi.params, "6 / 12 / 24");
    assert.match(rsi.signals.join(" "), /20–30 = oversold/);
    assert.match(rsi.signals.join(" "), /80–95\+ = overbought/);
    assert.match(rsi.signals.join(" "), /all three curl up together/);
    assert.match(rsi.signals.join(" "), /curl down together/);
  });
});

describe("Homily toggle helpers", () => {
  it("turns the full suite on when the master switch is enabled from the default off state", () => {
    assert.equal(homilyAnyPartOn(DEFAULT_HOMILY), false);
    const on = toggleHomilyMaster(DEFAULT_HOMILY);
    assert.equal(on.visible, true);
    assert.equal(on.macd, true);
    assert.equal(on.rsi, true);
    assert.equal(on.mcdx, true);
    assert.equal(on.te, true);
    assert.equal(on.bbe, true);
    assert.equal(on.gcand, true);
    assert.equal(on.cyq, true);
    assert.equal(on.hvn, true);
    assert.equal(on.squeeze, true);
    const off = toggleHomilyMaster(on);
    assert.equal(off.visible, false);
    assert.equal(off.macd, true);
  });

  it("restores a previously chosen subset when the master switch is turned back on", () => {
    const subset = { ...DEFAULT_HOMILY, visible: false, macd: true, bbe: true };
    const on = toggleHomilyMaster(subset);
    assert.equal(on.visible, true);
    assert.equal(on.macd, true);
    assert.equal(on.bbe, true);
    assert.equal(on.rsi, false);
  });

  it("turns the master switch on when any individual tool is enabled", () => {
    const next = patchHomilySettings(DEFAULT_HOMILY, { macd: true });
    assert.equal(next.visible, true);
    assert.equal(next.macd, true);
    assert.equal(next.rsi, false);
    const modeOnly = patchHomilySettings(DEFAULT_HOMILY, { mcdxMode: "cyq" });
    assert.equal(modeOnly.visible, false);
    assert.equal(modeOnly.mcdxMode, "cyq");
  });

  it("keeps the current MCDX mode when enabling the full suite", () => {
    const next = enableFullHomilySuite({ ...DEFAULT_HOMILY, mcdxMode: "cyq" });
    assert.equal(next.visible, true);
    assert.equal(next.mcdxMode, "cyq");
    assert.equal(next.hvn, true);
    assert.equal(next.squeeze, true);
  });

  it("turns the master switch on when Volatility Hole is enabled", () => {
    const next = patchHomilySettings(DEFAULT_HOMILY, { squeeze: true });
    assert.equal(next.visible, true);
    assert.equal(next.squeeze, true);
    assert.equal(next.macd, false);
  });
});

describe("Homily help popup placement", () => {
  it("opens to the right of the anchor and flips left or up at the viewport edge", () => {
    const right = placeHomilyHelpPopup(
      { right: 360, left: 20, top: 40 } as DOMRect,
      { width: 320, height: 240 },
      { width: 1200, height: 800 },
    );
    assert.equal(right.left, 368);
    assert.equal(right.top, 40);
    const flipped = placeHomilyHelpPopup(
      { right: 1180, left: 860, top: 700 } as DOMRect,
      { width: 320, height: 240 },
      { width: 1200, height: 800 },
    );
    assert.ok(flipped.left < 860);
    assert.ok(flipped.top <= 560);
    assert.ok(flipped.left >= 8);
    assert.ok(flipped.top >= 8);
  });
});
