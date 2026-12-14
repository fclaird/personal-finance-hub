import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { zonedUtcSeconds } from "@/lib/charts/bars";
import {
  extendedPriceFromSchwabEntry,
  extendedSessionChange,
  latestExtendedClose,
  listExtendedPhase,
  regularCloseFromDaily,
} from "@/lib/charts/extendedQuote";

function at(year: number, month: number, day: number, hour: number, minute: number): Date {
  return new Date(zonedUtcSeconds(year, month, day, hour, minute) * 1000);
}

describe("list extended-hours phase", () => {
  it("hides the block during the regular session and shows sun or moon around it in winter", () => {
    assert.equal(listExtendedPhase(at(2026, 1, 12, 3, 59)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 1, 12, 4, 0)), "premarket");
    assert.equal(listExtendedPhase(at(2026, 1, 12, 8, 36)), "premarket");
    assert.equal(listExtendedPhase(at(2026, 1, 12, 9, 29)), "premarket");
    assert.equal(listExtendedPhase(at(2026, 1, 12, 9, 30)), "regular");
    assert.equal(listExtendedPhase(at(2026, 1, 12, 15, 59)), "regular");
    assert.equal(listExtendedPhase(at(2026, 1, 12, 16, 0)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 1, 12, 19, 59)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 1, 12, 20, 0)), "afterHours");
  });

  it("uses the same clock on the summer side of DST", () => {
    assert.equal(listExtendedPhase(at(2026, 7, 13, 4, 0)), "premarket");
    assert.equal(listExtendedPhase(at(2026, 7, 13, 9, 30)), "regular");
    assert.equal(listExtendedPhase(at(2026, 7, 13, 16, 0)), "afterHours");
    assert.equal(at(2026, 7, 13, 9, 30).toISOString(), "2026-07-13T13:30:00.000Z");
    assert.equal(at(2026, 1, 12, 9, 30).toISOString(), "2026-01-12T14:30:00.000Z");
  });

  it("follows the Friday before and the Monday after the spring-forward and the fall-back", () => {
    assert.equal(listExtendedPhase(at(2026, 3, 6, 16, 0)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 3, 9, 4, 0)), "premarket");
    assert.equal(listExtendedPhase(at(2026, 3, 9, 9, 30)), "regular");
    assert.equal(listExtendedPhase(at(2026, 10, 30, 9, 29)), "premarket");
    assert.equal(listExtendedPhase(at(2026, 10, 30, 9, 30)), "regular");
    assert.equal(listExtendedPhase(at(2026, 11, 2, 4, 0)), "premarket");
    assert.equal(listExtendedPhase(at(2026, 11, 2, 16, 0)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 11, 2, 3, 30)), "afterHours");
  });

  it("keeps the most recent extended session on weekends and NYSE holidays", () => {
    assert.equal(listExtendedPhase(at(2026, 1, 10, 11, 0)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 1, 11, 18, 0)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 12, 25, 10, 0)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 12, 24, 10, 0)), "regular");
  });
});

describe("extended change versus the regular close", () => {
  it("measures the dollar and percent gap on both sides of DST", () => {
    assert.equal(listExtendedPhase(at(2026, 1, 12, 16, 30)), "afterHours");
    assert.equal(listExtendedPhase(at(2026, 7, 13, 16, 30)), "afterHours");
    assert.deepEqual(extendedSessionChange(708.2, 705.29), {
      dollars: 708.2 - 705.29,
      percent: ((708.2 - 705.29) / 705.29) * 100,
    });
    const loss = extendedSessionChange(99, 100);
    assert.equal(loss?.dollars, -1);
    assert.equal(loss?.percent, -1);
  });

  it("returns null when a price is missing or not positive", () => {
    assert.equal(extendedSessionChange(null, 100), null);
    assert.equal(extendedSessionChange(101, null), null);
    assert.equal(extendedSessionChange(0, 100), null);
    assert.equal(extendedSessionChange(101, 0), null);
  });
});

describe("extended price sources", () => {
  it("reads Schwab's extended layer and ignores the regular close", () => {
    const price = extendedPriceFromSchwabEntry({
      quote: { lastPrice: 705.29, closePrice: 705.29, mark: 705.29 },
      regular: { regularMarketLastPrice: 705.29 },
      extended: { lastPrice: 707.8, mark: 707.75 },
    });
    assert.equal(price, 707.8);
    assert.equal(extendedPriceFromSchwabEntry({ quote: { lastPrice: 707.8, closePrice: 705.29 } }), null);
  });

  it("uses the latest extended-hours candle when the quote has no extended layer", () => {
    const close = latestExtendedClose([
      { time: zonedUtcSeconds(2026, 1, 12, 9, 30), close: 100 },
      { time: zonedUtcSeconds(2026, 1, 12, 15, 55), close: 101 },
      { time: zonedUtcSeconds(2026, 1, 12, 16, 5), close: 102 },
      { time: zonedUtcSeconds(2026, 1, 12, 19, 55), close: 103.5 },
      { time: "2026-01-12", close: 101 },
    ]);
    assert.equal(close, 103.5);
    assert.equal(latestExtendedClose([{ time: zonedUtcSeconds(2026, 1, 12, 10, 0), close: 100 }]), null);
  });

  it("uses the previous daily close once today's bar exists, including across the fall-back weekend", () => {
    const bars = [
      { time: "2026-10-30", close: 100 },
      { time: "2026-11-02", close: 104 },
    ];
    assert.equal(regularCloseFromDaily(bars, "2026-11-02"), 100);
    assert.equal(regularCloseFromDaily(bars, "2026-11-01"), 104);
    assert.equal(regularCloseFromDaily([], "2026-11-02"), null);
  });
});
