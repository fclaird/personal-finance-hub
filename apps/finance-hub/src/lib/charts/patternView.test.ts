import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { emptyPatternMuteState, toggleMutedId } from "@/lib/charts/patternMute";
import {
  activeChartPattern,
  clampPatternIndex,
  indexAfterPatternMute,
  patternStepperLabel,
  steppableChartPatterns,
  stepPatternIndex,
} from "@/lib/charts/patternView";

const patterns = [
  { id: "ascending-triangle:10:80", kind: "ascending-triangle" as const },
  { id: "cup-handle:12:78", kind: "cup-handle" as const },
  { id: "flat-base:14:76", kind: "flat-base" as const },
];

describe("1-at-a-time pattern viewer", () => {
  it("defaults to the first candidate and steps with wrap-around", () => {
    assert.equal(clampPatternIndex(0, 3), 0);
    assert.equal(activeChartPattern(patterns, 0)?.id, "ascending-triangle:10:80");
    assert.equal(stepPatternIndex(0, 3, 1), 1);
    assert.equal(stepPatternIndex(2, 3, 1), 0);
    assert.equal(stepPatternIndex(0, 3, -1), 2);
    assert.equal(patternStepperLabel(1, 4), "2/4");
  });

  it("clamps when the candidate list shrinks and resets cleanly on an empty list", () => {
    assert.equal(clampPatternIndex(5, 2), 1);
    assert.equal(clampPatternIndex(3, 0), 0);
    assert.equal(activeChartPattern([], 0), null);
  });

  it("mutes the active detection and advances to the next unmuted candidate", () => {
    const muted = toggleMutedId(emptyPatternMuteState(), patterns[0]!.id);
    const after = steppableChartPatterns(patterns, muted);
    assert.deepEqual(
      after.map((row) => row.id),
      ["cup-handle:12:78", "flat-base:14:76"],
    );
    assert.equal(indexAfterPatternMute(patterns, after, 0, muted), 0);
    assert.equal(activeChartPattern(after, 0)?.id, "cup-handle:12:78");
  });

  it("keeps muted candidates steppable when Show muted is on and advances past the muted one", () => {
    const muted = { ...toggleMutedId(emptyPatternMuteState(), patterns[0]!.id), showMuted: true };
    const after = steppableChartPatterns(patterns, muted);
    assert.equal(after.length, 3);
    assert.equal(indexAfterPatternMute(patterns, after, 0, muted), 1);
  });
});
