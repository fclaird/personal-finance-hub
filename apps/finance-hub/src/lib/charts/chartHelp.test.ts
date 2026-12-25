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
});
