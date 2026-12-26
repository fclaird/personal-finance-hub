import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parsePhonePush } from "@/lib/phoneCharts/parsePush";
import type { PhonePush } from "@/lib/phoneCharts/protocol";

import {
  closePhonePatternAlert,
  dismissPhonePatternAlertToday,
  phoneAlertFlashBySymbol,
  phoneAlertsForSymbol,
  visiblePhonePatternAlerts,
} from "./patternAlerts";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

const alert = {
  patternId: "TSLA|1d|cup-handle:10:80",
  symbol: "TSLA",
  interval: "1d" as const,
  kind: "cup-handle",
  formation: "Cup & Handle",
  status: "forming",
  direction: "bullish",
  breakout: 100,
  target: 122,
  targetPct: 22,
  invalidation: 92,
};

describe("phone pattern alerts", () => {
  it("round-trips compact Book alerts on PhonePush and drops a quantity leak", () => {
    const push: PhonePush = {
      snapshot: { asOf: "2026-12-09T15:00:00.000Z", book: [], watchlist: [] },
      candles: {},
      alerts: [alert],
    };
    const parsed = parsePhonePush(push);
    assert.equal(parsed?.alerts?.[0]?.symbol, "TSLA");
    assert.equal(parsed?.alerts?.[0]?.targetPct, 22);
    assert.equal(JSON.stringify(parsed).includes("quantity"), false);
    assert.equal(parsePhonePush({ ...push, snapshot: { ...push.snapshot, quantity: 17 } }), null);
  });

  it("re-ups a dismissed alert the next ET day and keeps Confirm & Close shut", () => {
    const storage = memoryStorage();
    dismissPhonePatternAlertToday(storage, alert.patternId, "2026-12-24");
    assert.equal(visiblePhonePatternAlerts([alert], storage, "2026-12-24").length, 0);
    assert.equal(visiblePhonePatternAlerts([alert], storage, "2026-12-25").length, 1);
    closePhonePatternAlert(storage, alert.patternId);
    assert.equal(visiblePhonePatternAlerts([alert], storage, "2026-12-26").length, 0);
  });

  it("scopes the chart popup to the current ticker and maps flash tones", () => {
    const other = { ...alert, patternId: "PLTR|1d|cup-handle:1:2", symbol: "PLTR", direction: "bearish", target: 20, breakout: 30 };
    assert.deepEqual(phoneAlertsForSymbol([alert, other], "tsla").map((row) => row.symbol), ["TSLA"]);
    assert.deepEqual(phoneAlertFlashBySymbol([alert, other]), { TSLA: "bullish", PLTR: "bearish" });
  });
});
