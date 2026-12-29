import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { evaluateGuardrails, readGuardrails, writeGuardrails } from "@/lib/allocation/guardrails";
import { taxonomyBucket } from "@/lib/allocation/taxonomyBucket";
import { isLegacyRedirectPath, isPathAllowedForFlavor, navForFlavor } from "@/lib/flavors/registry";

describe("allocation guardrails and redirects", () => {
  it("flags a concentrated name and a cash floor breach", () => {
    const evaluation = evaluateGuardrails({
      settings: {
        maxSingleNamePct: 0.25,
        minCashFloorUsd: 10_000,
        routeTaxablePct: 0.5,
        routeIraPct: 0.3,
        route529Pct: 0.2,
      },
      rows: [
        { underlyingSymbol: "PLTR", spotMarketValue: 80_000, syntheticMarketValue: 5_000 },
        { underlyingSymbol: "MSFT", spotMarketValue: 15_000, syntheticMarketValue: 0 },
      ],
      cashUsd: 4_000,
    });
    assert.equal(evaluation.maxName?.symbol, "PLTR");
    assert.equal(evaluation.capBreached, true);
    assert.equal(evaluation.cashFloorBreached, true);
  });

  it("persists routing weights in SQLite", () => {
    const db = new Database(":memory:");
    const saved = writeGuardrails(db, { minCashFloorUsd: 25000, route529Pct: 0.1, routeTaxablePct: 0.6, routeIraPct: 0.3 });
    assert.equal(saved.minCashFloorUsd, 25000);
    const read = readGuardrails(db);
    assert.equal(read.minCashFloorUsd, 25000);
  });

  it("labels missing taxonomy as Unclassified and keeps bookmarked allocation paths", () => {
    assert.equal(taxonomyBucket(new Map(), "ZZZZ", "sector"), "Unclassified");
    assert.equal(navForFlavor("main").some((item) => item.href === "/diversification"), false);
    assert.equal(isLegacyRedirectPath("/diversification"), true);
    assert.equal(isPathAllowedForFlavor("/rebalancing", "main"), true);
  });
});
