import { CHART_MODE_LABEL, CHART_MODES, type ChartMode } from "@/lib/charts/chartMode";
import type { IndicatorSettings } from "@/lib/charts/indicatorSettings";

/** Overlay trio cycled by ArrowUp / ArrowDown on the desktop chart. */
export const CHART_OVERLAY_VIEWS = ["off", "ma", "ichimoku"] as const;

export type ChartOverlayView = (typeof CHART_OVERLAY_VIEWS)[number];

export const CHART_OVERLAY_LABEL: Record<ChartOverlayView, string> = {
  off: "Overlays off",
  ma: "MA Ribbon",
  ichimoku: "Ichimoku",
};

export function cycleChartMode(current: ChartMode, direction: -1 | 1): ChartMode {
  const index = CHART_MODES.indexOf(current);
  const from = index < 0 ? 0 : index;
  return CHART_MODES[(from + direction + CHART_MODES.length) % CHART_MODES.length]!;
}

export function chartModeCycleLabel(mode: ChartMode): string {
  return CHART_MODE_LABEL[mode];
}

/**
 * Exclusive overlay view. Mixed states (both on, or neither matching) count as Off
 * so the next Down lands on MA Ribbon and the next Up lands on Ichimoku.
 */
export function detectChartOverlayView(settings: Pick<IndicatorSettings, "maVisible" | "ichimoku">): ChartOverlayView {
  if (settings.maVisible && !settings.ichimoku.visible) return "ma";
  if (!settings.maVisible && settings.ichimoku.visible) return "ichimoku";
  return "off";
}

export function applyChartOverlayView(settings: IndicatorSettings, view: ChartOverlayView): IndicatorSettings {
  if (view === "ma") {
    return { ...settings, maVisible: true, ichimoku: { ...settings.ichimoku, visible: false } };
  }
  if (view === "ichimoku") {
    return { ...settings, maVisible: false, ichimoku: { ...settings.ichimoku, visible: true } };
  }
  return { ...settings, maVisible: false, ichimoku: { ...settings.ichimoku, visible: false } };
}

export function cycleChartOverlayView(
  settings: IndicatorSettings,
  direction: -1 | 1,
): { view: ChartOverlayView; settings: IndicatorSettings } {
  const current = detectChartOverlayView(settings);
  const index = CHART_OVERLAY_VIEWS.indexOf(current);
  const view = CHART_OVERLAY_VIEWS[(index + direction + CHART_OVERLAY_VIEWS.length) % CHART_OVERLAY_VIEWS.length]!;
  return { view, settings: applyChartOverlayView(settings, view) };
}
