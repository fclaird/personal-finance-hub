import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { candlePriceRange, referencePriceOnScale } from "@/lib/charts/referenceScale";

describe("reference lines and autoscale", () => {
  it("leaves the candle range unchanged when a far cost basis and extended print are on", () => {
    const bars = [
      { low: 70, high: 82 },
      { low: 78, high: 91 },
    ];
    const alone = candlePriceRange(bars);
    const withLines = candlePriceRange(bars, [11.5, 140]);
    assert.deepEqual(alone, { min: 70, max: 91 });
    assert.deepEqual(withLines, alone);
    assert.equal(referencePriceOnScale(11.5, withLines), false);
    assert.equal(referencePriceOnScale(140, withLines), false);
    assert.equal(referencePriceOnScale(80, withLines), true);
  });
});
