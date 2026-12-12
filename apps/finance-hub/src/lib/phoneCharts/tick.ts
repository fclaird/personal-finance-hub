import { logError } from "@/lib/log";
import { getDb } from "@/lib/db";

import { maybePushPhoneCharts, phoneChartsFlavor, phoneChartsTarget, type PhonePushEnv } from "@/lib/phoneCharts/push";
import { pollPhoneSyncRequest } from "@/lib/phoneCharts/syncPoll";

/**
 * One scheduler minute: read the phone flag, and push only when that flag is set
 * or the session window and content hash say the book changed.
 * The poll itself does not write. Clearing a flag is one write. A push is one write.
 */
export async function runPhoneChartsTick(
  deps: {
    env?: PhonePushEnv;
    fetchImpl?: typeof fetch;
    log?: (context: string, err: unknown) => void;
    now?: number;
  } = {},
): Promise<void> {
  if (!phoneChartsTarget(deps.env)) return;
  let forced = false;
  try {
    const polled = await pollPhoneSyncRequest(deps);
    forced = polled.ran === true;
  } catch (error) {
    (deps.log ?? logError)("phone_charts_sync_poll", error);
  }
  try {
    await maybePushPhoneCharts(
      {
        flavor: phoneChartsFlavor(deps.env),
        dataMode: "schwab",
        asOf: new Date(deps.now ?? Date.now()).toISOString(),
        force: forced,
      },
      { db: getDb(), ...deps },
    );
  } catch (error) {
    (deps.log ?? logError)("phone_charts_push", error);
  }
}
