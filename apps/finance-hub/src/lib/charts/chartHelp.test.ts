import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CHART_HELP, CHART_HELP_IDS, chartHelpEntry } from "@/lib/charts/chartHelp";

describe("chart help copy", () => {
  it("covers every mode and overlay with what, how, and practice notes", () => {
    assert.ok(CHART_HELP_IDS.includes("modeSwitcher"));
    assert.ok(CHART_HELP_IDS.includes("msBuyZone"));
    assert.ok(CHART_HELP_IDS.includes("squeeze"));
    const homily = chartHelpEntry("modeHomily");
    assert.match(homily.subtitle ?? "", /#1 Primary Signal/);
    assert.match(homily.what, /Volatility Hole is the #1 primary buy\/sell signal/);
    for (const id of CHART_HELP_IDS) {
      const entry = chartHelpEntry(id);
      assert.equal(entry.id, id);
      assert.ok(entry.title.trim().length > 0, `${id} title`);
      assert.ok(entry.what.trim().length > 0, `${id} what`);
      assert.ok(entry.how.length >= 2, `${id} how`);
      assert.ok(entry.practice.length >= 2, `${id} practice`);
      assert.equal(CHART_HELP[id], entry);
    }
  });

  it("explains Patterns in plain English, including Daily/Weekly, Forming, Triggered, Inv, and Target", () => {
    const entry = chartHelpEntry("patterns");
    const blob = [entry.what, ...entry.how, ...entry.practice, entry.note ?? "", ...entry.legend.map((item) => item.label)].join(" ");
    assert.match(entry.params, /Daily \(D\) and Weekly \(W\)/);
    assert.match(blob, /Cup & Handle/);
    assert.match(blob, /Head & Shoulders/);
    assert.match(blob, /Inverse Head & Shoulders/);
    assert.match(blob, /Double Top/);
    assert.match(blob, /Double Bottom/);
    assert.match(blob, /Ascending Triangle/);
    assert.match(blob, /Descending Triangle/);
    assert.match(blob, /Symmetrical Triangle/);
    assert.match(blob, /Bull Flag/);
    assert.match(blob, /Bear Flag/);
    assert.match(blob, /Flat Base/);
    assert.match(blob, /Forming/);
    assert.match(blob, /Triggered/);
    assert.match(blob, /Breakout \/ Neckline/);
    assert.match(blob, /Inv/);
    assert.match(blob, /Target/);
    assert.match(blob, /measured-move/);
    assert.match(blob, /closing past the yellow dashed neckline, rim, or breakout line/i);
    assert.match(blob, /flips Forming to Triggered/);
    assert.match(blob, /anticipating a Forming setup/);
    assert.match(blob, /retest of it afterward/);
  });
});
