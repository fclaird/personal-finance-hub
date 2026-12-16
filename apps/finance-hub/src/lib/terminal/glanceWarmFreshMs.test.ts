import assert from "node:assert/strict";
import { test } from "node:test";

import { glanceWarmFreshMs } from "./glanceCache";

test("glance warmer waits out a closed session instead of rebuilding every tick", () => {
  const open = new Date("2026-05-20T15:00:00.000Z");
  const closed = new Date("2026-05-20T20:00:30.000Z");
  assert.equal(glanceWarmFreshMs(open), 30_000);
  assert.equal(glanceWarmFreshMs(closed), 5 * 60_000);
});
