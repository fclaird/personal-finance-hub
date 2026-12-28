import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  alertIsMuted,
  emptyPatternMuteState,
  patternIsMuted,
  readPatternMuteState,
  toggleMutedId,
  toggleMutedKind,
  togglePatternDetectionMute,
  visibleMutedAlerts,
  visibleMutedPatterns,
  writePatternMuteState,
} from "@/lib/charts/patternMute";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("pattern mute state", () => {
  it("defaults muted patterns to hidden and round-trips local storage", () => {
    const storage = memory();
    assert.deepEqual(readPatternMuteState(storage), emptyPatternMuteState());
    const muted = toggleMutedKind(toggleMutedId(emptyPatternMuteState(), "double-top:1:2"), "bull-flag");
    writePatternMuteState(storage, muted);
    const restored = readPatternMuteState(storage);
    assert.equal(patternIsMuted({ id: "double-top:1:2", kind: "double-top" }, restored), true);
    assert.equal(patternIsMuted({ id: "flat-base:3:9", kind: "bull-flag" }, restored), true);
    assert.equal(visibleMutedPatterns([{ id: "flat-base:3:9", kind: "flat-base" as const }], restored).length, 1);
    assert.equal(
      visibleMutedPatterns(
        [
          { id: "double-top:1:2", kind: "double-top" as const },
          { id: "flat-base:3:9", kind: "flat-base" as const },
        ],
        restored,
      ).map((row) => row.id).join(","),
      "flat-base:3:9",
    );
  });

  it("mutes alerts by kind or detected id unless Show muted is on", () => {
    const state = toggleMutedKind(emptyPatternMuteState(), "head-shoulders");
    const alerts = [
      { patternId: "TSLA|1d|head-shoulders:4:20", kind: "head-shoulders", formation: "Head & Shoulders" },
      { patternId: "TSLA|1d|flat-base:8:30", kind: "flat-base", formation: "Flat Base" },
    ];
    assert.equal(alertIsMuted(alerts[0]!, state), true);
    assert.deepEqual(
      visibleMutedAlerts(alerts, state).map((row) => row.formation),
      ["Flat Base"],
    );
    assert.equal(visibleMutedAlerts(alerts, { ...state, showMuted: true }).length, 2);
  });

  it("unmutes a detection even when its whole kind was muted", () => {
    const kindMuted = toggleMutedKind(emptyPatternMuteState(), "flat-base");
    const unmuted = togglePatternDetectionMute(kindMuted, { id: "flat-base:3:9", kind: "flat-base" });
    assert.equal(patternIsMuted({ id: "flat-base:3:9", kind: "flat-base" }, unmuted), false);
  });
});
