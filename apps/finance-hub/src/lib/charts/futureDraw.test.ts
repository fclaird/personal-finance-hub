import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { zonedUtcSeconds } from "@/lib/charts/bars";
import { barsAfterOrigin, drawTimeFromLogical, futureWhitespaceBars, timeBarsAhead } from "@/lib/charts/futureDraw";

describe("future drawing times", () => {
  it("steps a daily point off Friday onto Monday instead of the last bar", () => {
    const times = ["2024-01-03", "2024-01-04", "2024-01-05"];
    assert.equal(drawTimeFromLogical(times, 2, "1d"), "2024-01-05");
    assert.equal(drawTimeFromLogical(times, 2.2, "1d"), "2024-01-08");
    assert.equal(drawTimeFromLogical(times, 3, "1d"), "2024-01-08");
    assert.notEqual(drawTimeFromLogical(times, 10, "1d"), "2024-01-05");
  });

  it("leaves several months of daily sessions, and the same span of intraday bars", () => {
    assert.ok(futureWhitespaceBars("1d") >= 120);
    const far = timeBarsAhead("2024-01-05", "1d", futureWhitespaceBars("1d"));
    assert.equal(typeof far, "string");
    assert.ok(String(far) > "2024-06-01");
    assert.equal(futureWhitespaceBars("5m"), futureWhitespaceBars("1d") * 78);
    assert.equal(futureWhitespaceBars("15m"), futureWhitespaceBars("1d") * 26);
    assert.equal(futureWhitespaceBars("60m"), futureWhitespaceBars("1d") * 7);
  });

  it("places the next 5-minute point on Monday's open after Friday's last bar", () => {
    const friday = zonedUtcSeconds(2024, 1, 5, 15, 55);
    const monday = zonedUtcSeconds(2024, 1, 8, 9, 30);
    const times = [friday - 300, friday];
    assert.equal(drawTimeFromLogical(times, 2, "5m"), monday);
    assert.equal(timeBarsAhead(friday, "5m", 1), monday);
    assert.equal(barsAfterOrigin(friday, monday, "5m"), 1);
  });

  it("counts a stored future daily point back to the same offset", () => {
    const origin = "2024-01-05";
    const future = timeBarsAhead(origin, "1d", 40);
    assert.equal(typeof future, "string");
    assert.ok(String(future) > origin);
    assert.equal(barsAfterOrigin(origin, future!, "1d"), 40);
  });
});
