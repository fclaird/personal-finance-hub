import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  legacyStrategyRedirect,
  parseStrategyLabSymbol,
  resolveStrategyView,
  strategyLabHref,
} from "@/lib/strategy/strategyViews";

describe("strategy views and lab deep links", () => {
  it("maps legacy tabs onto the four Wave 2 views", () => {
    assert.equal(resolveStrategyView("situations"), "active");
    assert.equal(resolveStrategyView("realized"), "history");
    assert.equal(resolveStrategyView("naked-calls"), "ledger");
    assert.equal(legacyStrategyRedirect("situations"), "/strategies/active");
    assert.equal(legacyStrategyRedirect("covered-calls"), "/strategies/ledger?type=covered-calls");
  });

  it("builds and parses Strategy Lab ?symbol= deep links", () => {
    assert.equal(strategyLabHref("pltr"), "/strategy-lab?symbol=PLTR");
    assert.equal(parseStrategyLabSymbol("pltr"), "PLTR");
    assert.equal(parseStrategyLabSymbol(["nvda"]), "NVDA");
    assert.equal(parseStrategyLabSymbol(undefined), "");
  });
});
