import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PHONE_INTERVAL_KEY, readPhoneDrawings, readPhoneInterval, writePhoneDrawings, writePhoneInterval } from "@/lib/phoneCharts/prefs";

function memory() {
  const box = new Map<string, string>();
  return {
    getItem: (key: string) => box.get(key) ?? null,
    setItem: (key: string, value: string) => {
      box.set(key, value);
    },
  };
}

describe("phone local settings", () => {
  it("remembers the last phone timeframe and ignores a desktop-only one", () => {
    const storage = memory();
    assert.equal(readPhoneInterval(storage), "1d");
    writePhoneInterval(storage, "60m");
    assert.equal(storage.getItem(PHONE_INTERVAL_KEY), "60m");
    assert.equal(readPhoneInterval(storage), "60m");
    storage.setItem(PHONE_INTERVAL_KEY, "15m");
    assert.equal(readPhoneInterval(storage), "1d");
  });

  it("keeps trendlines on the phone and drops any other drawing type", () => {
    const storage = memory();
    writePhoneDrawings(storage, "TSLA", [
      {
        id: "t1",
        type: "trend",
        a: { time: "2024-01-02", price: 10 },
        b: { time: "2024-02-02", price: 12 },
        extend: "both",
        color: "#E4E4E7",
        width: 2,
        dash: "solid",
      },
    ]);
    assert.equal(readPhoneDrawings(storage, "TSLA")[0]?.extend, "both");
    assert.equal(readPhoneDrawings(storage, "AMD").length, 0);
  });
});
