import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { acceptSyncRequest, clearSyncRequest, PHONE_SNAPSHOT_STALE_MS, readSyncState, snapshotNeedsSync } from "@/lib/phoneCharts/syncRequest";

const NOW = Date.parse("2026-12-11T16:47:00.000Z");

describe("phone sync request rules", () => {
  it("asks for a sync only when the snapshot is at least fifteen minutes old", () => {
    assert.equal(snapshotNeedsSync(new Date(NOW - 6 * 60_000).toISOString(), NOW), false);
    assert.equal(snapshotNeedsSync(new Date(NOW - PHONE_SNAPSHOT_STALE_MS).toISOString(), NOW), true);
    assert.equal(snapshotNeedsSync(null, NOW), false);
  });

  it("cools down after a request is cleared and keeps a pending request", () => {
    const first = acceptSyncRequest({ requestedAt: null, acceptedAt: null }, NOW);
    assert.equal(first.accepted, true);
    const pending = acceptSyncRequest(first.state, NOW + 20_000);
    assert.equal(pending.accepted, true);
    assert.equal(pending.state.requestedAt, first.state.requestedAt);
    const cleared = clearSyncRequest(first.state);
    assert.equal(cleared.requestedAt, null);
    const cooled = acceptSyncRequest(cleared, NOW + 60_000);
    assert.equal(cooled.accepted, false);
    const later = acceptSyncRequest(cleared, NOW + 4 * 60_000);
    assert.equal(later.accepted, true);
    assert.equal(readSyncState(JSON.stringify(later.state)).requestedAt, later.state.requestedAt);
  });
});
