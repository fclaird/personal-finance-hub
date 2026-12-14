import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DrawingDocument } from "@/lib/charts/drawings";
import { forgetLocalDrawings, localDrawingsFor, LOCAL_DRAWINGS_KEY, mergeLocalDrawings } from "@/lib/charts/localDrawings";

const trend: DrawingDocument = {
  version: 1,
  locked: false,
  hidden: false,
  drawings: [
    {
      id: "local-trend",
      type: "trend",
      a: { time: "2024-01-02", price: 10 },
      b: { time: "2024-02-02", price: 12 },
      color: "#E4E4E7",
      width: 2,
      dash: "solid",
    },
  ],
};

const strike: DrawingDocument = {
  version: 1,
  locked: false,
  hidden: false,
  drawings: [
    {
      id: "server-line",
      type: "hline",
      a: { time: "2024-01-03", price: 250 },
      color: "#F23645",
      width: 2,
      dash: "dashed",
    },
  ],
};

function memory() {
  const box = new Map<string, string>();
  return {
    getItem: (key: string) => box.get(key) ?? null,
    setItem: (key: string, value: string) => {
      box.set(key, value);
    },
    removeItem: (key: string) => {
      box.delete(key);
    },
  };
}

describe("local drawing migration", () => {
  it("keeps a local line when the server document is empty", () => {
    const storage = memory();
    storage.setItem(LOCAL_DRAWINGS_KEY, JSON.stringify({ tsla: trend, AMD: strike }));
    assert.equal(localDrawingsFor(storage, "TSLA")?.drawings[0]?.id, "local-trend");
    const empty = { version: 1 as const, locked: false, hidden: false, drawings: [] };
    const merged = mergeLocalDrawings(empty, localDrawingsFor(storage, "TSLA"));
    assert.equal(merged.migrated, true);
    assert.equal(merged.document.drawings[0]?.id, "local-trend");
    forgetLocalDrawings(storage, "TSLA");
    assert.equal(localDrawingsFor(storage, "TSLA"), null);
    assert.equal(localDrawingsFor(storage, "AMD")?.drawings[0]?.id, "server-line");
  });

  it("keeps both sets when the ids differ and does not replace the server copy", () => {
    const merged = mergeLocalDrawings(strike, trend);
    assert.equal(merged.migrated, true);
    assert.deepEqual(
      merged.document.drawings.map((drawing) => drawing.id),
      ["server-line", "local-trend"],
    );
    const again = mergeLocalDrawings(merged.document, trend);
    assert.equal(again.migrated, false);
    assert.equal(again.document.drawings.length, 2);
  });
});
