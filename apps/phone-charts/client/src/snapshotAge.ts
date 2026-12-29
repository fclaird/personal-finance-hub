import { isUsEquityRegularSessionOpen } from "@/lib/market/usEquitySession";

/** Chart and Brief treat a snapshot as stale after this during the regular session. */
export const PHONE_STALE_RTH_MS = 15 * 60 * 1000;

/** Off-hours stale threshold. */
export const PHONE_STALE_OFF_MS = 4 * 60 * 60 * 1000;

/** Phone waits this long for a newer Mac snapshot after asking for a sync. */
export const PHONE_SYNC_POLL_MS = 90_000;

export function snapshotAgeMs(asOf: string | null | undefined, nowMs: number): number | null {
  if (!asOf) return null;
  const then = Date.parse(asOf);
  if (!Number.isFinite(then)) return null;
  const age = nowMs - then;
  return Number.isFinite(age) && age >= 0 ? age : 0;
}

export function formatRelativeAge(asOf: string | null | undefined, nowMs: number): string {
  const age = snapshotAgeMs(asOf, nowMs);
  if (age == null) return "";
  const minutes = Math.round(age / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export function snapshotIsStale(asOf: string | null | undefined, now: Date): boolean {
  const age = snapshotAgeMs(asOf, now.getTime());
  if (age == null) return false;
  const limit = isUsEquityRegularSessionOpen(now) ? PHONE_STALE_RTH_MS : PHONE_STALE_OFF_MS;
  return age > limit;
}

export function snapshotAgeLabel(asOf: string | null | undefined, now: Date): { text: string; stale: boolean } {
  const relative = formatRelativeAge(asOf, now.getTime());
  if (!relative) return { text: "", stale: false };
  if (snapshotIsStale(asOf, now)) return { text: `Stale · ${relative} · Tap to sync`, stale: true };
  return { text: relative, stale: false };
}

export function formatClockHm(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** Shown when the 90s sync poll ends without a newer `asOf`. */
export function macOfflineNotice(asOf: string | null | undefined): string {
  const clock = formatClockHm(asOf);
  return clock ? `Mac offline — showing last snapshot (${clock})` : "Mac offline — showing last snapshot";
}
