import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { holdingTermForDates } from "@/lib/tax/holdingPeriod";
import { taxBucketFromAccount } from "@/lib/tax/taxScope";
import { flagWashSales } from "@/lib/tax/washSale";
import { fifoMatchClosingLeg } from "@/lib/analytics/periodReport";

describe("holding period", () => {
  it("treats 365 days as short-term and 366 as long-term", () => {
    assert.equal(holdingTermForDates("2025-01-01", "2026-01-01"), "short");
    assert.equal(holdingTermForDates("2025-01-01", "2026-01-02"), "long");
  });
});

describe("tax bucket split", () => {
  it("maps joint brokerage to taxable and IRAs / 529s to tax-sheltered", () => {
    assert.equal(taxBucketFromAccount("Brokerage", "joint_brokerage", "brokerage"), "taxable");
    assert.equal(taxBucketFromAccount("Roth IRA", "c_roth-IRA", "retirement"), "tax_sheltered");
    assert.equal(taxBucketFromAccount("Schwab", "c_trad-IRA", "brokerage"), "tax_sheltered");
    assert.equal(taxBucketFromAccount("Schwab", "c_roth-IRA", "brokerage"), "tax_sheltered");
    assert.equal(taxBucketFromAccount("Schwab", "brit_roth-IRA", "brokerage"), "tax_sheltered");
    assert.equal(taxBucketFromAccount("Schwab", "C_SEP-IRA", "brokerage"), "tax_sheltered");
    assert.equal(taxBucketFromAccount("Vanguard 529", "529", "529"), "tax_sheltered");
  });
});

describe("FIFO acquisition dates", () => {
  it("keeps the opening date on the matched lot", () => {
    const lots = [{ qty: 100, perUnit: 10, acquiredYmd: "2025-01-15" }];
    const matched = fifoMatchClosingLeg(lots, -100, 12);
    assert.equal(matched.complete, true);
    assert.equal(matched.matches[0]?.acquiredYmd, "2025-01-15");
    assert.equal(holdingTermForDates(matched.matches[0]?.acquiredYmd, "2026-02-01"), "long");
  });
});

describe("wash sales", () => {
  it("flags a taxable loss when the same symbol is bought within 30 days", () => {
    const flags = flagWashSales(
      [
        {
          id: "loss1",
          accountId: "schwab_tax",
          taxBucket: "taxable",
          symbol: "AAPL",
          tradeDate: "2026-06-15",
          realizedDollars: -400,
        },
      ],
      [
        {
          accountId: "schwab_tax",
          accountLabel: "joint_brokerage",
          taxBucket: "taxable",
          symbol: "AAPL",
          tradeDate: "2026-06-20",
          quantity: 10,
        },
      ],
    );
    assert.equal(flags.length, 1);
    assert.equal(flags[0]?.iraRepurchase, false);
  });

  it("flags a taxable loss when the replacement purchase is in an IRA", () => {
    const flags = flagWashSales(
      [
        {
          id: "loss2",
          accountId: "schwab_tax",
          taxBucket: "taxable",
          symbol: "MSFT",
          tradeDate: "2026-03-01",
          realizedDollars: -250,
        },
      ],
      [
        {
          accountId: "schwab_ira",
          accountLabel: "IRA",
          taxBucket: "tax_sheltered",
          symbol: "MSFT",
          tradeDate: "2026-03-10",
          quantity: 5,
        },
      ],
    );
    assert.equal(flags.length, 1);
    assert.equal(flags[0]?.iraRepurchase, true);
  });

  it("does not flag a loss when the repurchase is outside the 30-day window", () => {
    const flags = flagWashSales(
      [
        {
          id: "loss3",
          accountId: "schwab_tax",
          taxBucket: "taxable",
          symbol: "AAPL",
          tradeDate: "2026-01-01",
          realizedDollars: -100,
        },
      ],
      [
        {
          accountId: "schwab_tax",
          accountLabel: "joint_brokerage",
          taxBucket: "taxable",
          symbol: "AAPL",
          tradeDate: "2026-03-15",
          quantity: 10,
        },
      ],
    );
    assert.equal(flags.length, 0);
  });
});
