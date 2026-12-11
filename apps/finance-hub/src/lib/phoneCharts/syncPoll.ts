import { logError } from "@/lib/log";
import { runSchwabHoldingsSync } from "@/lib/schwab/holdingsSync";

import { phoneChartsFlavor, phoneChartsTarget, type PhonePushEnv } from "@/lib/phoneCharts/push";

export type PhoneSyncResult = { ok: boolean; error?: string };

type Gate = { current: boolean };
const defaultGate: Gate = { current: false };

/**
 * Outbound poll for a phone "sync requested" flag. Never throws.
 * The phone cannot reach the Mac. This only runs when the Pages URL and bearer token are set.
 */
export async function pollPhoneSyncRequest(
  deps: {
    env?: PhonePushEnv;
    fetchImpl?: typeof fetch;
    sync?: () => Promise<PhoneSyncResult>;
    log?: (context: string, err: unknown) => void;
    gate?: Gate;
  } = {},
): Promise<{ ran: boolean; skipped?: boolean }> {
  const target = phoneChartsTarget(deps.env ?? process.env);
  if (!target) return { ran: false, skipped: true };
  const gate = deps.gate ?? defaultGate;
  if (gate.current) return { ran: false, skipped: true };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const log = deps.log ?? logError;
  const headers = { authorization: `Bearer ${target.token}` };
  let requestedAt: string | null = null;
  try {
    const response = await fetchImpl(`${target.url}/api/push/sync-request`, { headers });
    if (!response.ok) {
      log("phone_charts_sync_poll", new Error(`status ${response.status}`));
      return { ran: false };
    }
    const body = (await response.json()) as { requestedAt?: unknown };
    requestedAt = typeof body.requestedAt === "string" ? body.requestedAt : null;
  } catch (error) {
    log("phone_charts_sync_poll", error instanceof Error ? new Error(error.message) : new Error("network"));
    return { ran: false };
  }
  if (!requestedAt) return { ran: false };

  gate.current = true;
  try {
    const sync =
      deps.sync ??
      (() => runSchwabHoldingsSync({ flavor: phoneChartsFlavor(deps.env ?? process.env), dataMode: "schwab" }));
    const result = await sync();
    if (!result.ok) log("phone_charts_sync_poll", new Error(result.error || "sync failed"));
  } catch (error) {
    log("phone_charts_sync_poll", error instanceof Error ? new Error(error.message) : new Error("sync failed"));
  } finally {
    gate.current = false;
    try {
      const cleared = await fetchImpl(`${target.url}/api/push/sync-request`, { method: "DELETE", headers });
      if (!cleared.ok) log("phone_charts_sync_poll", new Error(`status ${cleared.status}`));
    } catch (error) {
      log("phone_charts_sync_poll", error instanceof Error ? new Error(error.message) : new Error("network"));
    }
  }
  return { ran: true };
}
