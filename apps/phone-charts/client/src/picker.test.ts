import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PHONE_PICKER_INTERVALS,
  nextPhonePicker,
  phoneIntervalLabel,
  pickerBubbleLabel,
  pickerClosesOnKey,
  pickerSelect,
} from "./picker";

describe("phone picker bubbles", () => {
  it("labels the compact ticker and timeframe bubbles", () => {
    assert.equal(pickerBubbleLabel("PLTR"), "PLTR ▾");
    assert.equal(pickerBubbleLabel(" D "), "D ▾");
    assert.equal(phoneIntervalLabel("1d"), "D");
    assert.equal(phoneIntervalLabel("5m"), "5m");
    assert.equal(phoneIntervalLabel("60m"), "1H");
  });

  it("lists every phone timeframe and closes after a pick, Escape, or a second tap", () => {
    assert.deepEqual(
      PHONE_PICKER_INTERVALS.map((item) => item.id),
      ["5m", "60m", "1d", "1wk", "1mo"],
    );
    assert.equal(nextPhonePicker(null, "ticker"), "ticker");
    assert.equal(nextPhonePicker("ticker", "ticker"), null);
    assert.equal(nextPhonePicker("ticker", "timeframe"), "timeframe");
    assert.equal(nextPhonePicker(null, "views"), "views");
    assert.equal(nextPhonePicker("views", "views"), null);
    assert.equal(pickerClosesOnKey("Escape"), true);
    assert.equal(pickerClosesOnKey("Enter"), false);
    assert.deepEqual(pickerSelect("1d"), { value: "1d", open: null });
  });
});
