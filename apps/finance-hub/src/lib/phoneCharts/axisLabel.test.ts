import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { phoneCrosshairFormatter, phoneTickMarkFormatter } from "@/lib/phoneCharts/axisLabel";

describe("phone intraday axis labels", () => {
  it("prints 60m ticks and the crosshair in America/New_York", () => {
    const thirteen = Date.parse("2026-12-16T18:00:00.000Z") / 1000;
    const fourteen = Date.parse("2026-12-16T19:30:00.000Z") / 1000;
    const evening = Date.parse("2026-12-17T02:30:00.000Z") / 1000;
    assert.equal(phoneTickMarkFormatter(thirteen, 3), "13:00");
    assert.equal(phoneTickMarkFormatter(fourteen, 3), "14:30");
    assert.equal(phoneTickMarkFormatter(thirteen, 4), "13:00:00");
    assert.equal(phoneTickMarkFormatter(thirteen, 0), "2026");
    assert.equal(phoneTickMarkFormatter(thirteen, 1), "Dec");
    assert.equal(phoneTickMarkFormatter(thirteen, 2), "16");
    assert.equal(phoneCrosshairFormatter(thirteen), "Dec 16, 13:00");
    assert.equal(phoneCrosshairFormatter(fourteen), "Dec 16, 14:30");
    assert.equal(phoneTickMarkFormatter(evening, 3), "21:30");
    assert.equal(phoneTickMarkFormatter(evening, 2), "16");
    assert.equal(phoneCrosshairFormatter(evening), "Dec 16, 21:30");
  });

  it("follows eastern daylight time", () => {
    const fourteen = Date.parse("2026-07-15T18:00:00.000Z") / 1000;
    assert.equal(phoneTickMarkFormatter(fourteen, 3), "14:00");
    assert.equal(phoneCrosshairFormatter(fourteen), "Jul 15, 14:00");
  });

  it("leaves daily, weekly, and monthly labels to the chart", () => {
    assert.equal(phoneTickMarkFormatter({ year: 2026, month: 12, day: 16 }, 2), null);
    assert.equal(phoneTickMarkFormatter("2026-12-16", 2), null);
    assert.equal(phoneCrosshairFormatter({ year: 2026, month: 12, day: 16 }), null);
    assert.equal(phoneCrosshairFormatter("2026-12-16"), null);
  });
});
