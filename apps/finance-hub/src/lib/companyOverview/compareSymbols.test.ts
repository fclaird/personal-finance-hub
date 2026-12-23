import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addCompareSymbol,
  comparePageHref,
  parseCompareSymbols,
  removeCompareSymbol,
  replaceCompareSymbol,
  serializeCompareSymbols,
} from "@/lib/companyOverview/compareSymbols";

describe("compare query params", () => {
  it("uppercases, dedupes, and caps at four tickers", () => {
    assert.deepEqual(parseCompareSymbols("pltr, nvda, MSFT, nvda, amd, tsla"), ["PLTR", "NVDA", "MSFT", "AMD"]);
    assert.deepEqual(parseCompareSymbols("PLTR, pltr"), ["PLTR"]);
    assert.deepEqual(parseCompareSymbols(""), []);
    assert.deepEqual(parseCompareSymbols("???"), []);
  });

  it("serializes the href and round-trips one to four symbols", () => {
    assert.equal(serializeCompareSymbols(["pltr", "NVDA", "msft"]), "PLTR,NVDA,MSFT");
    assert.equal(comparePageHref([]), "/compare");
    assert.equal(comparePageHref(["pltr"]), "/compare?symbols=PLTR");
    assert.equal(comparePageHref("nvda, msft, amd, tsla, meta"), "/compare?symbols=NVDA,MSFT,AMD,TSLA");
  });

  it("adds, removes, and swaps slots without exceeding four names", () => {
    assert.deepEqual(addCompareSymbol(["PLTR"], "nvda"), ["PLTR", "NVDA"]);
    assert.deepEqual(addCompareSymbol(["PLTR", "NVDA", "MSFT", "AMD"], "TSLA"), ["PLTR", "NVDA", "MSFT", "AMD"]);
    assert.deepEqual(removeCompareSymbol(["PLTR", "NVDA", "MSFT"], "NVDA"), ["PLTR", "MSFT"]);
    assert.deepEqual(replaceCompareSymbol(["PLTR", "NVDA"], 0, "amd"), ["AMD", "NVDA"]);
  });
});
