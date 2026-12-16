/** How long a queued or just-finished phone sync blocks another request. */
export const PHONE_SYNC_COOLDOWN_MS = 3 * 60 * 1000;

/** The phone asks the Mac for a new Schwab sync when the snapshot is at least this old. */
export const PHONE_SNAPSHOT_STALE_MS = 15 * 60 * 1000;

export const SYNC_REQUEST_KEY = "sync-request";

export type SyncRequestState = {
  requestedAt: string | null;
  acceptedAt: string | null;
};

const EMPTY: SyncRequestState = { requestedAt: null, acceptedAt: null };

export function snapshotNeedsSync(asOf: string | null | undefined, now: number): boolean {
  if (!asOf) return false;
  const age = now - Date.parse(asOf);
  return Number.isFinite(age) && age >= PHONE_SNAPSHOT_STALE_MS;
}

export function readSyncState(raw: string | null): SyncRequestState {
  if (!raw) return { ...EMPTY };
  try {
    const parsed = JSON.parse(raw) as Partial<SyncRequestState>;
    return {
      requestedAt: typeof parsed.requestedAt === "string" ? parsed.requestedAt : null,
      acceptedAt: typeof parsed.acceptedAt === "string" ? parsed.acceptedAt : null,
    };
  } catch {
    return { ...EMPTY };
  }
}

function ageMs(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const age = now - Date.parse(iso);
  return Number.isFinite(age) && age >= 0 ? age : null;
}

/**
 * Accept a phone request unless one is already queued or the cooldown has not elapsed.
 * A pending request stays accepted so the phone can show refreshing.
 */
export function acceptSyncRequest(state: SyncRequestState, now: number): { state: SyncRequestState; accepted: boolean } {
  const pendingAge = ageMs(state.requestedAt, now);
  if (state.requestedAt && pendingAge != null && pendingAge < PHONE_SYNC_COOLDOWN_MS) {
    return { state, accepted: true };
  }
  const sinceAccept = ageMs(state.acceptedAt, now);
  if (!state.requestedAt && sinceAccept != null && sinceAccept < PHONE_SYNC_COOLDOWN_MS) {
    return { state, accepted: false };
  }
  const iso = new Date(now).toISOString();
  return { state: { requestedAt: iso, acceptedAt: iso }, accepted: true };
}

/** Drop the pending flag. The accept time stays so the cooldown still holds. */
export function clearSyncRequest(state: SyncRequestState): SyncRequestState {
  return { requestedAt: null, acceptedAt: state.acceptedAt };
}
