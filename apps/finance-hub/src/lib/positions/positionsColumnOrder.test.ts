import assert from "node:assert/strict";
import test from "node:test";

import { POSITIONS_COLUMN_DEFAULT_ORDER } from "./positionsColumnOrder";

test("positions default order includes symbol page syntheticShares column", () => {
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("syntheticShares"));
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("positionTheta"));
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("account"));
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("costShare"));
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("unrealizedPnl"));
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("dayPnl"));
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("marginSecured"));
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("roi"));
  assert.ok(POSITIONS_COLUMN_DEFAULT_ORDER.includes("annualizedRoi"));
});
