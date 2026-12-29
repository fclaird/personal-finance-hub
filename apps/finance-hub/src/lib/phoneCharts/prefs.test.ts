import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PHONE_ICHIMOKU_KEY,
  PHONE_INTERVAL_KEY,
  phoneIchimokuStored,
  readPhoneDesktopLines,
  readPhoneDrawings,
  readPhoneIchimoku,
  readPhoneInterval,
  readPhonePatterns,
  readPhoneScreen,
  readPhoneStrikes,
  readPhoneVolume,
  writePhoneDesktopLines,
  writePhonePatterns,
  writePhoneScreen,
  writePhoneStrikes,
  writePhoneVolume,
  writePhoneDrawings,
  writePhoneIchimoku,
  writePhoneInterval,
} from "@/lib/phoneCharts/prefs";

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

  it("round-trips a trendline whose endpoint is in the future", () => {
    const storage = memory();
    const futureUnix = 1_893_456_000;
    writePhoneDrawings(storage, "QQQ", [
      {
        id: "future",
        type: "trend",
        a: { time: "2026-12-14", price: 610.25 },
        b: { time: futureUnix, price: 640 },
        extend: "right",
        color: "#E4E4E7",
        width: 2,
        dash: "solid",
      },
    ]);
    const loaded = readPhoneDrawings(storage, "QQQ")[0];
    assert.equal(loaded?.type, "trend");
    if (loaded?.type !== "trend") return;
    assert.equal(loaded.a.time, "2026-12-14");
    assert.equal(loaded.a.price, 610.25);
    assert.equal(loaded.b.time, futureUnix);
    assert.equal(loaded.b.price, 640);
  });

  it("falls back to desktop Ichimoku visibility until the phone Cloud toggle is stored", () => {
    const storage = memory();
    assert.equal(phoneIchimokuStored(storage), false);
    assert.equal(readPhoneIchimoku(storage, true), true);
    assert.equal(readPhoneIchimoku(storage, false), false);
    writePhoneIchimoku(storage, false);
    assert.equal(storage.getItem(PHONE_ICHIMOKU_KEY), "0");
    assert.equal(phoneIchimokuStored(storage), true);
    assert.equal(readPhoneIchimoku(storage, true), false);
    writePhoneIchimoku(storage, true);
    assert.equal(readPhoneIchimoku(storage, false), true);
  });

  it("defaults volume, strikes, and desktop lines on and remembers an off choice", () => {
    const storage = memory();
    assert.equal(readPhoneVolume(storage), true);
    assert.equal(readPhoneStrikes(storage), true);
    assert.equal(readPhoneDesktopLines(storage), true);
    writePhoneVolume(storage, false);
    writePhoneStrikes(storage, false);
    writePhoneDesktopLines(storage, false);
    assert.equal(readPhoneVolume(storage), false);
    assert.equal(readPhoneStrikes(storage), false);
    assert.equal(readPhoneDesktopLines(storage), false);
  });

  it("defaults Patterns off and remembers an on choice", () => {
    const storage = memory();
    assert.equal(readPhonePatterns(storage), false);
    writePhonePatterns(storage, true);
    assert.equal(readPhonePatterns(storage), true);
    writePhonePatterns(storage, false);
    assert.equal(readPhonePatterns(storage), false);
  });

  it("defaults a fresh phone session to Brief and remembers Chart", () => {
    const storage = memory();
    assert.equal(readPhoneScreen(storage), "brief");
    writePhoneScreen(storage, "chart");
    assert.equal(readPhoneScreen(storage), "chart");
  });
});
