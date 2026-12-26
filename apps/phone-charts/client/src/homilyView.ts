import { computeHomilySuite, type HomilyComputeFlags, type HomilySuite } from "@/lib/charts/homily/suite";
import type { ChartCandle } from "@/lib/charts/types";

import { phoneHomilySuiteOn, phoneVolHoleOn, type PhoneCloudMode } from "./cloudMode";

const OFF_FLAGS: HomilyComputeFlags = {
  macd: false,
  rsi: false,
  mcdx: false,
  te: false,
  bbe: false,
  gcand: false,
  cyq: false,
  hvn: false,
  squeeze: false,
  mcdxMode: "rsi",
};

/** Price-pane Homily flags for the phone Cloud cycle. Extra panes stay off on the small chart. */
export function phoneHomilyFlags(mode: PhoneCloudMode): HomilyComputeFlags {
  if (phoneHomilySuiteOn(mode)) {
    return { ...OFF_FLAGS, bbe: true, gcand: true, cyq: true, hvn: true, squeeze: true };
  }
  if (phoneVolHoleOn(mode)) {
    return { ...OFF_FLAGS, bbe: true, squeeze: true };
  }
  return OFF_FLAGS;
}

export function buildPhoneHomilyView(bars: readonly ChartCandle[], mode: PhoneCloudMode): HomilySuite | null {
  if (!phoneVolHoleOn(mode) || bars.length === 0) return null;
  return computeHomilySuite(bars, phoneHomilyFlags(mode), null);
}
