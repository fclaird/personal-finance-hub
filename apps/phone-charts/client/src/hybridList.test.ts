import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hybridPhoneList } from "./hybridList";
import { scrubIndex, scrubMoved } from "./scrubWheel";

const quote = (changePercent: number) => ({
  mark: 10,
  last: 10,
  close: 10,
  change: 0,
  changePercent,
  extendedPrice: null,
  updatedAt: "2026-12-09T15:00:00.000Z",
});

describe("phone hybrid list and scrub wheel", () => {
  it("lists book names first and drops a watchlist duplicate", () => {
    const rows = hybridPhoneList(
      [
        { symbol: "TSLA", bucket: ">15%", lines: [] },
        { symbol: "NVDA", bucket: "5-15%", lines: [] },
      ],
      ["NVDA", "AMD", "amd"],
      { TSLA: quote(0.017), NVDA: quote(-0.02), AMD: quote(0.01) },
    );
    assert.deepEqual(
      rows.map((row) => [row.symbol, row.kind, row.bucket]),
      [
        ["TSLA", "book", ">15%"],
        ["NVDA", "book", "5-15%"],
        ["AMD", "watch", null],
      ],
    );
    assert.equal(Math.round((rows[0]?.changePct ?? 0) * 10) / 10, 1.7);
    assert.equal(rows[2]?.changePct, 1);
  });

  it("turns drag distance into a clamped or wrapped option index", () => {
    assert.equal(scrubMoved(8), false);
    assert.equal(scrubMoved(9), true);
    assert.equal(scrubIndex({ startIndex: 1, deltaY: 28, count: 5 }), 2);
    assert.equal(scrubIndex({ startIndex: 1, deltaY: -56, count: 5 }), 0);
    assert.equal(scrubIndex({ startIndex: 4, deltaY: 80, count: 5 }), 4);
    assert.equal(scrubIndex({ startIndex: 4, deltaY: 28, count: 5, wrap: true }), 0);
    assert.equal(scrubIndex({ startIndex: 0, deltaY: -28, count: 5, wrap: true }), 4);
  });
});
