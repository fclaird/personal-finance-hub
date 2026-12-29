import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bookAlertCardVisibleForView, hideBookAlertCardForView } from "@/lib/charts/patternBookAlertView";

const alert = { patternId: "PLTR|1d|ascending-triangle:10:80", symbol: "PLTR", interval: "1d" };

describe("Book Pattern Alert View Chart hide", () => {
  it("hides the floating card for the current view without treating it as dismissed", () => {
    const hidden = hideBookAlertCardForView(alert);
    assert.equal(bookAlertCardVisibleForView(alert, null, { symbol: "PLTR", interval: "1d" }), true);
    assert.equal(bookAlertCardVisibleForView(alert, hidden, { symbol: "PLTR", interval: "1d" }), false);
    assert.equal(bookAlertCardVisibleForView(alert, hidden, { symbol: "TSLA", interval: "1d" }), true);
  });

  it("keeps a second alert on the same ticker hidden after View Chart, including another interval", () => {
    const hidden = hideBookAlertCardForView(alert);
    const weekly = { patternId: "PLTR|1wk|cup-handle:10:80", symbol: "PLTR", interval: "1wk" };
    assert.equal(bookAlertCardVisibleForView(weekly, hidden, { symbol: "PLTR", interval: "1d" }), false);
    assert.equal(bookAlertCardVisibleForView(weekly, hidden, { symbol: "PLTR", interval: "1wk" }), false);
    assert.equal(bookAlertCardVisibleForView(weekly, hidden, { symbol: "TSLA", interval: "1wk" }), true);
  });
});
