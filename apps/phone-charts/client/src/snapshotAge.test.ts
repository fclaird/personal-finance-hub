import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatRelativeAge,
  macOfflineNotice,
  PHONE_SYNC_POLL_MS,
  snapshotAgeLabel,
  snapshotIsStale,
} from "./snapshotAge";

describe("phone snapshot age", () => {
  it("shows a calm relative age while the snapshot is fresh", () => {
    const now = new Date("2026-12-29T15:02:00.000Z");
    assert.equal(formatRelativeAge("2026-12-29T15:00:00.000Z", now.getTime()), "2m ago");
    assert.deepEqual(snapshotAgeLabel("2026-12-29T15:00:00.000Z", now), { text: "2m ago", stale: false });
  });

  it("marks a snapshot stale after 15 minutes in the regular session", () => {
    const now = new Date("2026-12-29T16:00:00.000Z"); // Tuesday 11:00 ET
    assert.equal(snapshotIsStale("2026-12-29T15:40:00.000Z", now), true);
    assert.equal(snapshotAgeLabel("2026-12-29T15:40:00.000Z", now).text, "Stale · 20m ago · Tap to sync");
    assert.equal(snapshotIsStale("2026-12-29T15:50:00.000Z", now), false);
  });

  it("uses a 4 hour stale window off hours and reports a Mac-offline timeout", () => {
    const now = new Date("2026-12-29T02:00:00.000Z"); // Monday evening ET
    assert.equal(snapshotIsStale("2026-12-28T23:00:00.000Z", now), false);
    assert.equal(snapshotIsStale("2026-12-28T21:00:00.000Z", now), true);
    assert.equal(PHONE_SYNC_POLL_MS, 90_000);
    assert.equal(macOfflineNotice("2026-12-29T15:04:00.000Z"), "Mac offline — showing last snapshot (10:04 AM)");
  });
});
