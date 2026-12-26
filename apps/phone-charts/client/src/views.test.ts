import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { phoneViewOn, phoneViewOptions } from "./views";

describe("phone Views options", () => {
  it("lists Chart Patterns with the other overlay views", () => {
    const options = phoneViewOptions([
      { index: 0, label: "20D" },
      { index: 1, label: "50D" },
      { index: 2, label: "200D" },
    ]);
    assert.deepEqual(
      options.map((item) => item.id),
      ["patterns", "sma-0", "sma-1", "sma-2", "volume", "strikes", "lines"],
    );
    assert.equal(options[0]?.label, "Chart Patterns");
    assert.match(options[0]?.detail ?? "", /Shape identification/);
  });

  it("reads each Views toggle from the persisted phone overlay state", () => {
    const state = {
      patternsOn: true,
      smaOn: [true, false, true],
      volOn: false,
      strikesOn: true,
      showDesktop: false,
    };
    assert.equal(phoneViewOn("patterns", state), true);
    assert.equal(phoneViewOn("sma-1", state), false);
    assert.equal(phoneViewOn("volume", state), false);
    assert.equal(phoneViewOn("strikes", state), true);
    assert.equal(phoneViewOn("lines", state), false);
  });
});
