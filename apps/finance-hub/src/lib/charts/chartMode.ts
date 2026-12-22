import { DEFAULT_HOMILY, type HomilySettings, type IndicatorSettings } from "@/lib/charts/indicatorSettings";
import { homilyAnyPartOn } from "@/lib/charts/homily/homilyToggles";

export const CHART_MODES = ["standard", "homily", "marketsurge"] as const;

export type ChartMode = (typeof CHART_MODES)[number];

export const DEFAULT_CHART_MODE: ChartMode = "standard";

export const CHART_MODE_LABEL: Record<ChartMode, string> = {
  standard: "Standard",
  homily: "Homily / Singapore",
  marketsurge: "MarketSurge / IBD",
};

export function sanitizeChartMode(raw: unknown): ChartMode {
  return raw === "homily" || raw === "marketsurge" || raw === "standard" ? raw : DEFAULT_CHART_MODE;
}

/** Homily Phases 1–3. Squeeze / Exhaustion stays off unless the user already turned it on. */
export function enableHomilyModeSuite(homily: HomilySettings): HomilySettings {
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
    squeeze: homily.squeeze,
  };
}

/**
 * Switch the chart view. Homily sub-toggles are remembered when leaving that mode.
 * Standard and MarketSurge hide the Homily suite without wiping those choices.
 */
export function applyChartMode(settings: IndicatorSettings, mode: ChartMode): IndicatorSettings {
  if (mode === "homily") {
    const homily = homilyAnyPartOn(settings.homily) ? { ...settings.homily, visible: true } : enableHomilyModeSuite(settings.homily);
    return { ...settings, homily };
  }
  return { ...settings, homily: { ...settings.homily, visible: false } };
}

export function homilyVisibleForMode(mode: ChartMode, homily: HomilySettings): boolean {
  return mode === "homily" && homily.visible;
}

export function marketSurgeActive(mode: ChartMode): boolean {
  return mode === "marketsurge";
}

export function resetHomilyForStandard(): HomilySettings {
  return { ...DEFAULT_HOMILY };
}
