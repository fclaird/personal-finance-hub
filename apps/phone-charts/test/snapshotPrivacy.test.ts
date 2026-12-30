import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parsePhonePush } from "../../finance-hub/src/lib/phoneCharts/parsePush";
import type { PhonePush } from "../../finance-hub/src/lib/phoneCharts/protocol";

describe("phone snapshot privacy boundary", () => {
  it("keeps expiration, catalysts, and posture percentages and drops dollar or quantity leaks", () => {
    const clean: PhonePush = {
      snapshot: {
        asOf: "2026-12-16T15:00:00.000Z",
        book: [
          {
            symbol: "PLTR",
            bucket: ">15%",
            share: 0.18,
            netDelta: -20,
            lines: [{ price: 120, right: "C", side: "short", expiration: "2027-01-16" }],
          },
        ],
        watchlist: ["AMD"],
        catalysts: [{ symbol: "PLTR", date: "2026-12-22", timing: "AMC" }],
        posture: {
          liquidCashPct: 8.4,
          top3ConcentrationPct: 41,
          equitiesPct: 55,
          cashPct: 8.4,
          retirementPct: 22,
          plan529Pct: 4.6,
        },
      },
      candles: {},
    };
    const parsed = parsePhonePush(clean);
    assert.equal(parsed?.snapshot.book[0]?.lines[0]?.expiration, "2027-01-16");
    assert.equal(parsed?.snapshot.book[0]?.netDelta, -20);
    assert.equal(parsed?.snapshot.posture?.liquidCashPct, 8.4);
    assert.equal(parsed?.snapshot.catalysts?.[0]?.symbol, "PLTR");
    const json = JSON.stringify(parsed);
    assert.equal(json.includes("quantity"), false);
    assert.equal(json.includes("account"), false);
    assert.equal(json.includes("123456"), false);

    assert.equal(
      parsePhonePush({
        ...clean,
        snapshot: { ...clean.snapshot, cashUsd: 123456.78 },
      }),
      null,
    );
    assert.equal(
      parsePhonePush({
        ...clean,
        snapshot: {
          ...clean.snapshot,
          posture: { ...clean.snapshot.posture!, quantity: 17 },
        },
      }),
      null,
    );
  });
});
