import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { scheduleGuideSync, syncGuidesAfterVisibleRange, type FrameScheduler } from "@/lib/charts/guideSync";

function fakeFrames() {
  let queued: (() => void) | null = null;
  let nextId = 1;
  const cancelled: number[] = [];
  const frames: FrameScheduler = {
    request: (callback) => {
      queued = callback;
      return nextId++;
    },
    cancel: (id) => {
      cancelled.push(id);
      queued = null;
    },
  };
  return {
    frames,
    cancelled,
    flush() {
      const callback = queued;
      queued = null;
      callback?.();
    },
  };
}

describe("guide sync after chart layout", () => {
  it("applies the visible range before the first sync, then syncs again on the next frame", () => {
    const calls: string[] = [];
    const clock = fakeFrames();
    syncGuidesAfterVisibleRange(
      () => calls.push("range"),
      () => calls.push("guides"),
      clock.frames,
    );
    assert.deepEqual(calls, ["range", "guides"]);
    clock.flush();
    assert.deepEqual(calls, ["range", "guides", "guides"]);
  });

  it("cancels the pending layout frame on re-run or unmount", () => {
    const calls: string[] = [];
    const clock = fakeFrames();
    const cancel = scheduleGuideSync(() => calls.push("guides"), clock.frames);
    assert.deepEqual(calls, ["guides"]);
    cancel();
    clock.flush();
    assert.deepEqual(calls, ["guides"]);
    assert.deepEqual(clock.cancelled, [1]);
  });
});
