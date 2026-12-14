import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { zonedUtcSeconds } from "@/lib/charts/bars";
import {
  EXTENDED_HOURS_STORAGE_KEY,
  equitySession,
  extendedSessionShades,
  filterRegularSession,
  readExtendedHours,
  sessionShadeRects,
  writeExtendedHours,
} from "@/lib/charts/extendedHours";

function at(year: number, month: number, day: number, hour: number, minute: number): number {
  return zonedUtcSeconds(year, month, day, hour, minute);
}

describe("equity session in New York time", () => {
  it("splits a winter (EST) session at 4:00, 9:30, 16:00, and 20:00", () => {
    assert.equal(equitySession(at(2026, 1, 12, 3, 59)), "closed");
    assert.equal(equitySession(at(2026, 1, 12, 4, 0)), "premarket");
    assert.equal(equitySession(at(2026, 1, 12, 8, 36)), "premarket");
    assert.equal(equitySession(at(2026, 1, 12, 9, 29)), "premarket");
    assert.equal(equitySession(at(2026, 1, 12, 9, 30)), "regular");
    assert.equal(equitySession(at(2026, 1, 12, 15, 55)), "regular");
    assert.equal(equitySession(at(2026, 1, 12, 15, 59)), "regular");
    assert.equal(equitySession(at(2026, 1, 12, 16, 0)), "afterHours");
    assert.equal(equitySession(at(2026, 1, 12, 19, 59)), "afterHours");
    assert.equal(equitySession(at(2026, 1, 12, 20, 0)), "closed");
  });

  it("uses the same clock times in summer (EDT)", () => {
    assert.equal(equitySession(at(2026, 7, 13, 4, 0)), "premarket");
    assert.equal(equitySession(at(2026, 7, 13, 9, 30)), "regular");
    assert.equal(equitySession(at(2026, 7, 13, 16, 0)), "afterHours");
    assert.equal(equitySession(at(2026, 7, 13, 20, 0)), "closed");
    assert.equal(at(2026, 7, 13, 9, 30), Date.UTC(2026, 6, 13, 13, 30) / 1000);
    assert.equal(at(2026, 1, 12, 9, 30), Date.UTC(2026, 0, 12, 14, 30) / 1000);
  });

  it("keeps the Friday before and the Monday after the spring-forward", () => {
    assert.equal(at(2026, 3, 6, 16, 0), Date.UTC(2026, 2, 6, 21, 0) / 1000);
    assert.equal(at(2026, 3, 9, 16, 0), Date.UTC(2026, 2, 9, 20, 0) / 1000);
    assert.equal(equitySession(at(2026, 3, 6, 4, 0)), "premarket");
    assert.equal(equitySession(at(2026, 3, 6, 9, 30)), "regular");
    assert.equal(equitySession(at(2026, 3, 9, 4, 0)), "premarket");
    assert.equal(equitySession(at(2026, 3, 9, 9, 30)), "regular");
    assert.equal(equitySession(at(2026, 3, 9, 19, 0)), "afterHours");
    assert.equal(equitySession(Date.UTC(2026, 2, 8, 6, 30) / 1000), "closed");
    assert.equal(equitySession(Date.UTC(2026, 2, 8, 7, 0) / 1000), "closed");
  });

  it("keeps the Friday before and the Monday after the fall-back, including the repeated hour", () => {
    assert.equal(at(2026, 10, 30, 9, 30), Date.UTC(2026, 9, 30, 13, 30) / 1000);
    assert.equal(at(2026, 11, 2, 9, 30), Date.UTC(2026, 10, 2, 14, 30) / 1000);
    assert.equal(equitySession(at(2026, 10, 30, 8, 35)), "premarket");
    assert.equal(equitySession(at(2026, 10, 30, 15, 30)), "regular");
    assert.equal(equitySession(at(2026, 11, 2, 4, 0)), "premarket");
    assert.equal(equitySession(at(2026, 11, 2, 16, 0)), "afterHours");
    assert.equal(equitySession(Date.UTC(2026, 10, 1, 5, 30) / 1000), "closed");
    assert.equal(equitySession(Date.UTC(2026, 10, 1, 6, 30) / 1000), "closed");
  });

  it("closes Saturday and Sunday", () => {
    assert.equal(equitySession(at(2026, 1, 10, 10, 0)), "closed");
    assert.equal(equitySession(at(2026, 1, 11, 10, 0)), "closed");
  });
});

describe("regular-session filter", () => {
  it("drops premarket and after-hours bars and keeps the 9:30 and 15:55 prints", () => {
    const bars = [
      { time: at(2026, 1, 12, 4, 0), close: 1 },
      { time: at(2026, 1, 12, 8, 35), close: 2 },
      { time: at(2026, 1, 12, 9, 0), close: 3 },
      { time: at(2026, 1, 12, 9, 30), close: 4 },
      { time: at(2026, 1, 12, 15, 30), close: 5 },
      { time: at(2026, 1, 12, 15, 55), close: 6 },
      { time: at(2026, 1, 12, 16, 0), close: 7 },
      { time: at(2026, 1, 12, 19, 55), close: 8 },
      { time: at(2026, 1, 12, 20, 0), close: 9 },
      { time: "2026-01-12", close: 10 },
    ];
    const kept = filterRegularSession(bars).map((bar) => bar.close);
    assert.deepEqual(kept, [4, 5, 6, 10]);
  });
});

describe("extended-session shading", () => {
  it("bands each premarket and after-hours session, including across a DST change", () => {
    const fridayPre = [at(2026, 3, 6, 4, 0), at(2026, 3, 6, 9, 25)];
    const fridayRegular = at(2026, 3, 6, 9, 30);
    const fridayPost = [at(2026, 3, 6, 16, 0), at(2026, 3, 6, 19, 55)];
    const mondayPre = [at(2026, 3, 9, 4, 0), at(2026, 3, 9, 8, 36)];
    const shades = extendedSessionShades([
      { time: mondayPre[1]! },
      { time: fridayPost[0]! },
      { time: fridayPre[0]! },
      { time: fridayRegular },
      { time: fridayPre[1]! },
      { time: fridayPost[1]! },
      { time: mondayPre[0]! },
      { time: at(2026, 3, 9, 20, 0) },
    ]);
    assert.deepEqual(shades, [
      { start: fridayPre[0], end: fridayPre[1], kind: "premarket" },
      { start: fridayPost[0], end: fridayPost[1], kind: "afterHours" },
      { start: mondayPre[0], end: mondayPre[1], kind: "premarket" },
    ]);
  });

  it("clips shade rects to the plot and pads each band by half a bar", () => {
    const shades = [
      { start: 10, end: 20, kind: "premarket" as const },
      { start: -10, end: 5, kind: "afterHours" as const },
      { start: 90, end: 110, kind: "premarket" as const },
      { start: 200, end: 210, kind: "afterHours" as const },
    ];
    const rects = sessionShadeRects(shades, (time) => time, 5, 100, 40);
    assert.deepEqual(
      rects.map((rect) => ({ x: rect.x, width: rect.width, kind: rect.kind, height: rect.height })),
      [
        { x: 5, width: 20, kind: "premarket", height: 40 },
        { x: 0, width: 10, kind: "afterHours", height: 40 },
        { x: 85, width: 15, kind: "premarket", height: 40 },
      ],
    );
  });
});

describe("extended-hours preference", () => {
  it("defaults on and restores an explicit off", () => {
    const box = new Map<string, string>();
    const storage = {
      getItem: (key: string) => box.get(key) ?? null,
      setItem: (key: string, value: string) => {
        box.set(key, value);
      },
    };
    assert.equal(readExtendedHours(storage), true);
    writeExtendedHours(storage, false);
    assert.equal(box.get(EXTENDED_HOURS_STORAGE_KEY), "0");
    assert.equal(readExtendedHours(storage), false);
    writeExtendedHours(storage, true);
    assert.equal(readExtendedHours(storage), true);
    box.set(EXTENDED_HOURS_STORAGE_KEY, "nope");
    assert.equal(readExtendedHours(storage), true);
  });
});
