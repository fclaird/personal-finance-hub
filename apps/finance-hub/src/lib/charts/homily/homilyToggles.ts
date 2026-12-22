import { DEFAULT_HOMILY, type HomilySettings } from "@/lib/charts/indicatorSettings";

export const HOMILY_PART_KEYS = ["macd", "rsi", "mcdx", "te", "bbe", "gcand", "cyq", "hvn", "squeeze"] as const;

export type HomilyPartKey = (typeof HOMILY_PART_KEYS)[number];

export function homilyAnyPartOn(homily: HomilySettings): boolean {
  return HOMILY_PART_KEYS.some((key) => homily[key]);
}

export function enableFullHomilySuite(homily: HomilySettings): HomilySettings {
  return {
    ...homily,
    visible: true,
    macd: true,
    rsi: true,
    mcdx: true,
    te: true,
    bbe: true,
    gcand: true,
    cyq: true,
    hvn: true,
    squeeze: true,
  };
}

/** Master On with every tool still off turns the full suite on so the chart actually changes. */
export function toggleHomilyMaster(homily: HomilySettings): HomilySettings {
  if (homily.visible) return { ...homily, visible: false };
  if (!homilyAnyPartOn(homily)) return enableFullHomilySuite(homily);
  return { ...homily, visible: true };
}

/** Turning any sub-tool on also turns the master switch on so the tool can draw. */
export function patchHomilySettings(homily: HomilySettings, patch: Partial<HomilySettings>): HomilySettings {
  const next = { ...homily, ...patch };
  const turningPartOn = HOMILY_PART_KEYS.some((key) => patch[key] === true);
  if (turningPartOn && !homily.visible) next.visible = true;
  return next;
}

export function resetHomilySettings(): HomilySettings {
  return { ...DEFAULT_HOMILY };
}
