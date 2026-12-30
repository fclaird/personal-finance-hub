import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PhoneSnapshot } from "@/lib/phoneCharts/protocol";

import {
  bookRiskMarker,
  expiringBookOptions,
  formatDeltaShares,
  formatExpiryMd,
  formatPosturePct,
  formatSharePct,
  optionDte,
  optionIsItm,
  phoneStrikeLabel,
  postureMixRows,
} from "./householdBrief";

const NOW = new Date("2026-12-29T15:00:00.000Z");

describe("phone household brief helpers", () => {
  it("formats compact option expiry and strike labels", () => {
    assert.equal(formatExpiryMd("2026-01-16"), "1/16");
    assert.equal(formatExpiryMd("2026-12-05"), "12/5");
    assert.equal(phoneStrikeLabel({ price: 120, right: "C", side: "short", expiration: "2026-01-16" }), "SC 120 1/16");
    assert.equal(phoneStrikeLabel({ price: 95.5, right: "P", side: "long" }), "LP 95.5");
  });

  it("formats compact signed net delta share-equivalents", () => {
    assert.equal(formatDeltaShares(7700), "+7.7k");
    assert.equal(formatDeltaShares(-1200), "-1.2k");
    assert.equal(formatDeltaShares(250), "+250");
    assert.equal(formatDeltaShares(-50), "-50");
    assert.equal(formatDeltaShares(0), "0");
    assert.equal(formatDeltaShares(undefined), "—");
  });

  it("shows exact book weights and posture percentages", () => {
    assert.equal(formatSharePct(0.18), "18%");
    assert.equal(formatSharePct(0.052), "5.2%");
    assert.equal(formatPosturePct(12.4), "12%");
    assert.equal(formatPosturePct(4.2), "4.2%");
    assert.deepEqual(
      postureMixRows({
        liquidCashPct: 8,
        top3ConcentrationPct: 41,
        equitiesPct: 55,
        cashPct: 8,
        retirementPct: 22,
        plan529Pct: 5,
        realEstatePct: 10,
      }).map((row) => row.label),
      ["Equities", "Cash", "Retirement", "529", "Real estate"],
    );
  });

  it("flags options inside 14 DTE and marks ITM assignment risk", () => {
    assert.equal(optionDte("2026-12-29", NOW), 0);
    assert.equal(optionDte("2027-01-12", NOW), 14);
    assert.equal(optionIsItm({ price: 120, right: "C" }, 125), true);
    assert.equal(optionIsItm({ price: 120, right: "P" }, 125), false);
    const snapshot: PhoneSnapshot = {
      asOf: "2026-12-29T15:00:00.000Z",
      book: [
        {
          symbol: "PLTR",
          bucket: ">15%",
          share: 0.22,
          lines: [
            { price: 120, right: "C", side: "short", expiration: "2027-01-09" },
            { price: 80, right: "P", side: "short", expiration: "2027-03-20" },
          ],
        },
      ],
      watchlist: [],
      quotes: {
        PLTR: {
          mark: 125,
          last: 125,
          close: 120,
          change: 5,
          changePercent: 0.04,
          extendedPrice: null,
          updatedAt: "2026-12-29T15:00:00.000Z",
        },
      },
    };
    const expiring = expiringBookOptions(snapshot, NOW);
    assert.equal(expiring.length, 1);
    assert.equal(expiring[0]?.dte, 11);
    assert.equal(expiring[0]?.itm, true);
    assert.equal(bookRiskMarker(snapshot.book[0]!, snapshot.quotes?.PLTR, NOW), "11d · ITM · assign");
  });
});
