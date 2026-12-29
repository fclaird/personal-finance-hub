import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computeUnderlyingGroups, type Row } from "@/app/components/PositionsGroupedTable";

import {
  positionCostBasis,
  positionCostShare,
  positionDayPnl,
  positionMarkPrice,
  positionAnnualizedRoiPct,
  positionRoiPct,
  positionUnrealizedPnl,
  positionUnrealizedPnlPct,
  underlyingSpotPrice,
} from "./positionDisplay";

describe("position display semantics", () => {
  it("keeps Schwab mark and purchase cost on separate fields", () => {
    const schwab = {
      securityType: "equity",
      quantity: 10,
      price: 50,
      averagePrice: 20,
      marketValue: 500,
      isManual: false,
    };
    assert.equal(positionMarkPrice(schwab), 50);
    assert.equal(positionCostShare(schwab), 20);
    assert.equal(positionCostBasis(schwab), 200);
    assert.equal(positionUnrealizedPnl(schwab), 300);
    assert.equal(positionUnrealizedPnlPct(schwab), 150);
    assert.equal(positionRoiPct(schwab), 150);
    assert.equal(positionAnnualizedRoiPct({ ...schwab, purchaseDate: null }), null);
    const ann = positionAnnualizedRoiPct({ ...schwab, purchaseDate: "2025-12-29", asOf: "2026-12-29" });
    assert.ok(ann != null);
    assert.ok(Math.abs(ann - 150) < 1);
  });

  it("uses averagePrice as cost for manual rows even when price is the live mark", () => {
    const manual = {
      securityType: "equity",
      quantity: 4,
      price: 80,
      averagePrice: 25,
      marketValue: 320,
      isManual: true,
    };
    assert.equal(positionMarkPrice(manual), 80);
    assert.equal(positionCostShare(manual), 25);
    assert.equal(positionUnrealizedPnl(manual), 220);
  });

  it("applies the contract multiplier to option cost basis", () => {
    const opt = {
      securityType: "option",
      quantity: 2,
      price: 3,
      averagePrice: 1.5,
      marketValue: 600,
      contractMultiplier: 100,
    };
    assert.equal(positionCostBasis(opt), 300);
    assert.equal(positionUnrealizedPnl(opt), 300);
  });

  it("reads today's P&L from Schwab day profit/loss", () => {
    assert.equal(positionDayPnl({ securityType: "equity", quantity: 1, price: 1, marketValue: 1, schwabDayProfitLoss: -12.5 }), -12.5);
  });

  it("does not treat manual purchase cost as live spot", () => {
    const px = underlyingSpotPrice({
      underlying: "RKLB",
      underPx: new Map([["RKLB", 143.64]]),
      rows: [
        {
          securityType: "equity",
          quantity: 10,
          price: 12,
          averagePrice: 12,
          marketValue: 1436.4,
          isManual: true,
        },
      ],
    });
    assert.equal(px, 143.64);
  });

  it("falls back to mark-to-market implied spot instead of manual cost", () => {
    const px = underlyingSpotPrice({
      underlying: "RKLB",
      underPx: new Map(),
      rows: [
        {
          securityType: "equity",
          quantity: 10,
          price: 12,
          averagePrice: 12,
          marketValue: 500,
          isManual: true,
        },
      ],
    });
    assert.equal(px, 50);
  });

  it("computeUnderlyingGroups uses live spot rather than manual purchase cost for synthetic MV", () => {
    const rows = [
      {
        positionId: "m1",
        asOf: "2026-06-01",
        accountId: "manual_1",
        accountName: "Manual",
        accountType: "manual",
        symbol: "RKLB",
        securityName: "RKLB",
        securityType: "equity",
        underlyingSymbol: null,
        optionExpiration: null,
        optionRight: null,
        optionStrike: null,
        quantity: 10,
        averagePrice: 12,
        price: 50,
        marketValue: 500,
        delta: null,
        gamma: null,
        theta: null,
        dte: null,
        intrinsic: null,
        extrinsic: null,
        isManual: true,
      },
      {
        positionId: "o1",
        asOf: "2026-06-01",
        accountId: "schwab_1",
        accountName: "Schwab",
        accountType: "brokerage",
        symbol: "RKLB  261218C00050000",
        securityName: "RKLB call",
        securityType: "option",
        underlyingSymbol: "RKLB",
        effectiveUnderlyingSymbol: "RKLB",
        optionExpiration: "2026-12-18",
        optionRight: "C",
        optionStrike: 50,
        quantity: 1,
        averagePrice: 2,
        price: 3,
        marketValue: 300,
        delta: 0.5,
        gamma: null,
        theta: null,
        dte: 100,
        intrinsic: 0,
        extrinsic: 300,
        contractMultiplier: 100,
      },
    ] as Row[];
    const groups = computeUnderlyingGroups(rows, "symbol", true, new Map([["RKLB", 80]]));
    assert.equal(groups.length, 1);
    // 1 * 100 * 0.5 * 80 = 4000, not 1 * 100 * 0.5 * 12
    assert.equal(groups[0]!.syntheticMarketValue, 4000);
  });
});
