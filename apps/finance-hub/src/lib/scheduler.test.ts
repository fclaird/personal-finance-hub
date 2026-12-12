import assert from "node:assert/strict";
import test from "node:test";

import { runSchedulerTickExclusive } from "@/lib/scheduler";

test("a slow follow-up does not hold the scheduler overlap lock", async () => {
  const stats = { inFlight: false, overlapSkips: 0 };
  let warmSawLock = true;
  let secondRan = false;

  const first = runSchedulerTickExclusive(
    stats,
    () => new Promise((resolve) => setTimeout(resolve, 40)),
    () => {
      warmSawLock = stats.inFlight;
    },
  );
  await runSchedulerTickExclusive(stats, async () => {
    secondRan = true;
  });
  assert.equal(secondRan, false);
  assert.equal(stats.overlapSkips, 1);

  await first;
  assert.equal(warmSawLock, false);
  assert.equal(stats.inFlight, false);

  await runSchedulerTickExclusive(stats, async () => {
    secondRan = true;
  });
  assert.equal(secondRan, true);
  assert.equal(stats.overlapSkips, 1);
});
