import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createHubScheduler, type SchedulerTimers } from "@/lib/scheduler";

test("work started at the end of a tick does not keep the overlap lock", async () => {
  const stats = { inFlight: false, inFlightSince: null as number | null, overlapSkips: 0, ticksStarted: 0 };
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

test("a job timeout clears the in-flight flag so the next tick can run", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fh-job-timeout-"));
  const logPath = path.join(dir, "app.log");
  const previous = process.env.FINANCE_HUB_APP_LOG;
  process.env.FINANCE_HUB_APP_LOG = logPath;
  const stats = { inFlight: false, inFlightSince: null as number | null, overlapSkips: 0, ticksStarted: 0 };
  let now = 0;
  let nextId = 1;
  const tasks: Array<{ at: number; kind: "interval" | "timeout"; every: number; fn: () => void; id: number }> = [];
  const timers: SchedulerTimers = {
    setTimeout: (fn, ms) => {
      const id = nextId++;
      tasks.push({ at: now + ms, kind: "timeout", every: ms, fn, id });
      return id as unknown as NodeJS.Timeout;
    },
    setInterval: (fn, ms) => {
      const id = nextId++;
      tasks.push({ at: now + ms, kind: "interval", every: ms, fn, id });
      return id as unknown as NodeJS.Timeout;
    },
    clearTimeout: (id) => {
      const index = tasks.findIndex((task) => task.id === (id as unknown as number));
      if (index >= 0) tasks.splice(index, 1);
    },
    clearInterval: (id) => {
      const index = tasks.findIndex((task) => task.id === (id as unknown as number));
      if (index >= 0) tasks.splice(index, 1);
    },
  };
  const advance = (ms: number) => {
    const target = now + ms;
    for (;;) {
      const due = tasks.filter((task) => task.at <= target).sort((a, b) => a.at - b.at || a.id - b.id);
      const next = due[0];
      if (!next) break;
      now = next.at;
      if (next.kind === "interval") next.at = now + next.every;
      else {
        const index = tasks.findIndex((task) => task.id === next.id);
        if (index >= 0) tasks.splice(index, 1);
      }
      next.fn();
    }
    now = target;
  };
  const guard = createHubScheduler(() => new Promise(() => {}), {
    intervalMs: 60_000,
    initialDelayMs: 0,
    jobTimeoutMs: 1_000,
    timers,
    stats,
  });
  try {
    advance(1_000);
    assert.equal(stats.inFlight, false);
    assert.equal(stats.inFlightSince, null);
    assert.equal(stats.ticksStarted, 1);
    assert.match(fs.readFileSync(logPath, "utf8"), /job_timeout name=scheduler_tick ms=1000/);
    advance(59_000);
    assert.equal(stats.ticksStarted, 2);
    assert.equal(stats.inFlight, true);
  } finally {
    guard.stop();
    if (previous === undefined) delete process.env.FINANCE_HUB_APP_LOG;
    else process.env.FINANCE_HUB_APP_LOG = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
