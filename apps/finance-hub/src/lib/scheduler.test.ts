import assert from "node:assert/strict";
import test from "node:test";

import { createHubScheduler } from "@/lib/scheduler";

test("work started at the end of a tick does not keep the overlap lock", async () => {
  const stats = { inFlight: false, overlapSkips: 0, ticksStarted: 0 };
  let followUpSawLock: boolean | null = null;
  const guard = createHubScheduler(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      void (async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        followUpSawLock = stats.inFlight;
      })();
    },
    { intervalMs: 60_000, initialDelayMs: 0, stats },
  );

  await new Promise((resolve) => setTimeout(resolve, 50));
  guard.stop();
  assert.equal(stats.ticksStarted, 1);
  assert.equal(stats.overlapSkips, 0);
  assert.equal(followUpSawLock, false);
  assert.equal(stats.inFlight, false);
});
