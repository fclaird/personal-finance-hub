import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { withMarketDataRateLimit } from "./marketDataRateLimit";

describe("market data queue", () => {
  it("starts the next call when the previous one never settles", async () => {
    const previous = process.env.FINANCE_HUB_APP_LOG;
    process.env.FINANCE_HUB_APP_LOG = "0";
    let started = 0;
    try {
      void withMarketDataRateLimit("instruments", () => new Promise(() => {}), 40);
      const value = await withMarketDataRateLimit(
        "instruments",
        async () => {
          started += 1;
          return 5;
        },
        40,
      );
      assert.equal(value, 5);
      assert.equal(started, 1);
    } finally {
      if (previous === undefined) delete process.env.FINANCE_HUB_APP_LOG;
      else process.env.FINANCE_HUB_APP_LOG = previous;
    }
  });
});
