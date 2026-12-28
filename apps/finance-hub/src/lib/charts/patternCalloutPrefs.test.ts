import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  emptyPatternCalloutPrefs,
  readPatternCalloutPrefs,
  writePatternCalloutPrefs,
} from "@/lib/charts/patternCalloutPrefs";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe("pattern callout prefs", () => {
  it("defaults bubbles to shown and persists Hide bubbles", () => {
    const storage = memory();
    assert.deepEqual(readPatternCalloutPrefs(storage), emptyPatternCalloutPrefs());
    writePatternCalloutPrefs(storage, { hidden: true });
    assert.equal(readPatternCalloutPrefs(storage).hidden, true);
    writePatternCalloutPrefs(storage, { hidden: false });
    assert.equal(readPatternCalloutPrefs(storage).hidden, false);
  });
});
