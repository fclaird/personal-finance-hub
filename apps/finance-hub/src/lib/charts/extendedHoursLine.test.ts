import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CANDLE_DOWN, CANDLE_UP } from "@/lib/charts/palette";
import { extendedHoursLine, regularCloseForChart } from "@/lib/charts/extendedHoursLine";

describe("extended-hours price line", () => {
  it("labels after-hours in green when the print is above the close", () => {
    const line = extendedHoursLine({
      interval: "1d",
      phase: "afterHours",
      extendedPrice: 143.1,
      regularClose: 141.964,
    });
    assert.ok(line);
    assert.equal(line.phase, "afterHours");
    assert.equal(line.color, CANDLE_UP);
    assert.equal(line.title, "☾ AH 143.10 +0.8%");
  });

  it("labels premarket in red when the print is below the close", () => {
    const line = extendedHoursLine({
      interval: "1wk",
      phase: "premarket",
      extendedPrice: 141.9,
      regularClose: 142.468,
    });
    assert.ok(line);
    assert.equal(line.color, CANDLE_DOWN);
    assert.equal(line.title, "☀ PM 141.90 -0.4%");
  });

  it("uses the moon for the overnight and weekend phase", () => {
    const line = extendedHoursLine({
      interval: "1mo",
      phase: "afterHours",
      extendedPrice: 101,
      regularClose: 100,
    });
    assert.equal(line?.title.startsWith("☾ AH "), true);
  });

  it("skips regular hours, intraday charts, a missing print, and a print that matches the close", () => {
    const held = { extendedPrice: 143.1, regularClose: 142 };
    assert.equal(extendedHoursLine({ interval: "1d", phase: "regular", ...held }), null);
    assert.equal(extendedHoursLine({ interval: "5m", phase: "afterHours", ...held }), null);
    assert.equal(extendedHoursLine({ interval: "60m", phase: "premarket", ...held }), null);
    assert.equal(extendedHoursLine({ interval: "1d", phase: "afterHours", extendedPrice: null, regularClose: 142 }), null);
    assert.equal(extendedHoursLine({ interval: "1d", phase: "afterHours", extendedPrice: 142, regularClose: null }), null);
    assert.equal(extendedHoursLine({ interval: "1d", phase: "afterHours", extendedPrice: 142, regularClose: 142 }), null);
  });

  it("uses the quote close, and the daily candle only when the quote is missing", () => {
    assert.equal(regularCloseForChart("1d", 142, 100), 142);
    assert.equal(regularCloseForChart("1d", null, 142), 142);
    assert.equal(regularCloseForChart("1wk", null, 500), null);
    assert.equal(regularCloseForChart("1mo", null, 500), null);
  });
});
