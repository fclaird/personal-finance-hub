import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { emptyPatternMuteState, toggleMutedId } from "@/lib/charts/patternMute";
import { hideBookAlertCardForView, bookAlertCardVisibleForView } from "@/lib/charts/patternBookAlertView";
import {
  activeChartPattern,
  indexAfterPatternMute,
  patternStepperLabel,
  steppableChartPatterns,
  stepPatternIndex,
} from "@/lib/charts/patternView";
import { detectChartPatternCandidates, detectChartPatterns, PATTERN_MAX_CANDIDATES } from "@/lib/charts/patterns";

describe("phone pattern stepper", () => {
  it("shows one candidate at a time and labels the stepper position", () => {
    const rows = [
      { id: "a", kind: "ascending-triangle" as const },
      { id: "b", kind: "cup-handle" as const },
    ];
    assert.equal(activeChartPattern(rows, 0)?.id, "a");
    assert.equal(stepPatternIndex(0, 2, 1), 1);
    assert.equal(patternStepperLabel(0, 2), "1/2");
    assert.ok(PATTERN_MAX_CANDIDATES >= 4);
    assert.equal(typeof detectChartPatternCandidates, "function");
    assert.equal(typeof detectChartPatterns, "function");
  });

  it("mutes the active phone candidate and hides the floating alert after View Chart", () => {
    const rows = [
      { id: "ascending-triangle:10:80", kind: "ascending-triangle" as const },
      { id: "flat-base:12:78", kind: "flat-base" as const },
    ];
    const muted = toggleMutedId(emptyPatternMuteState(), rows[0]!.id);
    const after = steppableChartPatterns(rows, muted);
    assert.equal(indexAfterPatternMute(rows, after, 0, muted), 0);
    assert.equal(after[0]?.id, "flat-base:12:78");
    const alert = { patternId: "PLTR|1d|ascending-triangle:10:80", symbol: "PLTR", interval: "1d" };
    const hidden = hideBookAlertCardForView(alert);
    assert.equal(bookAlertCardVisibleForView(alert, hidden, { symbol: "PLTR", interval: "1d" }), false);
    const weekly = { patternId: "PLTR|1wk|cup-handle:1:2", symbol: "PLTR", interval: "1wk" };
    assert.equal(bookAlertCardVisibleForView(weekly, hidden, { symbol: "PLTR", interval: "1d" }), false);
  });
});
