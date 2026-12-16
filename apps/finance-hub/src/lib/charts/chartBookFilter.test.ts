import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { accountIs529, hiddenChartBookSymbols, type ChartAccountRef, type ChartPositionRef } from "@/lib/charts/chartBookFilter";

const plan: ChartAccountRef = {
  id: "manual_529",
  name: "Vanguard 529",
  nickname: null,
  type: "manual",
  accountBucket: "529",
};

const brokerage: ChartAccountRef = {
  id: "schwab_taxable",
  name: "Individual",
  nickname: null,
  type: "brokerage",
  accountBucket: "brokerage",
};

function lot(accountId: string, symbol: string, securityName: string, securityType: string, quantity = 10): ChartPositionRef {
  return { accountId, symbol, securityName, securityType, quantity };
}

describe("529 Vanguard funds on the chart list", () => {
  it("recognizes a 529 from the bucket or from the account name", () => {
    assert.equal(accountIs529(plan), true);
    assert.equal(accountIs529({ id: "x", name: "Utah 529 Plan", accountBucket: "brokerage" }), true);
    assert.equal(accountIs529({ id: "x", name: "Rollover IRA", nickname: "college 529", accountBucket: null }), true);
    assert.equal(accountIs529(brokerage), false);
  });

  it("hides a Vanguard mutual fund that is only in the 529 account", () => {
    const hidden = hiddenChartBookSymbols(
      [
        lot("manual_529", "VTSAX", "Vanguard Total Stock Market Index Fund", "fund", 100),
        lot("manual_529", "VTI", "Vanguard Total Stock Market ETF", "fund", 10),
        lot("schwab_taxable", "AAPL", "Apple", "equity", 5),
        lot("manual_529", "VFIAX", "Vanguard 500 Index Fund", "fund", 0),
      ],
      [plan, brokerage],
    );
    assert.deepEqual([...hidden], ["VTSAX"]);
  });

  it("keeps the ticker when a non-529 account holds it too", () => {
    const hidden = hiddenChartBookSymbols(
      [
        lot("manual_529", "VTSAX", "Vanguard Total Stock Market Index Fund", "fund"),
        lot("schwab_taxable", "VTSAX", "Vanguard Total Stock Market Index Fund", "fund", 2),
      ],
      [plan, brokerage],
    );
    assert.equal(hidden.size, 0);
  });

  it("does not hide an ETF or a fund that is not a Vanguard 529 holding", () => {
    const hidden = hiddenChartBookSymbols(
      [
        lot("manual_529", "VTI", "Vanguard Total Stock Market ETF", "fund"),
        {
          accountId: "manual_529",
          symbol: "VOO",
          securityName: "Vanguard S&P 500 ETF",
          securityType: "equity",
          assetType: "ETF",
          quantity: 4,
        },
        lot("schwab_taxable", "FXAIX", "Fidelity 500 Index Fund", "fund"),
        lot("manual_529", "AAPL", "Apple", "equity"),
      ],
      [plan, brokerage],
    );
    assert.equal(hidden.size, 0);
  });
});
