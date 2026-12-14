import { DEFAULT_DRAW_STYLE, type DrawDash, type DrawStyle, type TrendExtend } from "@/lib/charts/drawings";
import { EXTENDED_HOURS_STORAGE_KEY } from "@/lib/charts/extendedHours";
import { INDICATOR_SETTINGS_KEY, sanitizeIndicatorSettings, type IndicatorSettings } from "@/lib/charts/indicatorSettings";
import { CHART_INTERVAL_STORAGE_KEY, resolveChartInterval } from "@/lib/charts/intervals";
import { CHANGE_MODE_STORAGE_KEY, CHART_LIST_STORAGE_KEY, type ChangeMode, type ChartListTab } from "@/lib/charts/symbolList";
import type { ChartInterval } from "@/lib/charts/types";

/** One local blob for every Charts control that is not tied to a single ticker. */
export const CHART_PREFS_KEY = "fh.chart.prefs.v1";

const MAGNET_KEY = "fh.chart.magnet";

export type ChartPrefs = {
  version: 1;
  indicators: IndicatorSettings;
  interval: ChartInterval;
  extendedHours: boolean;
  list: ChartListTab;
  changeMode: ChangeMode;
  magnet: boolean;
  pen: DrawStyle;
  trendExtend: TrendExtend;
};

type PrefsStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function defaultChartPrefs(): ChartPrefs {
  return {
    version: 1,
    indicators: sanitizeIndicatorSettings(undefined),
    interval: "1d",
    extendedHours: true,
    list: "book",
    changeMode: "percent",
    magnet: false,
    pen: { ...DEFAULT_DRAW_STYLE },
    trendExtend: "none",
  };
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function sanitizePen(raw: unknown): DrawStyle {
  const src = asRecord(raw);
  const color = typeof src.color === "string" && /^#[0-9a-fA-F]{6}$/.test(src.color) ? src.color : DEFAULT_DRAW_STYLE.color;
  const width = src.width === 1 || src.width === 2 || src.width === 3 || src.width === 4 ? src.width : DEFAULT_DRAW_STYLE.width;
  const dash: DrawDash = src.dash === "dashed" || src.dash === "dotted" || src.dash === "solid" ? src.dash : DEFAULT_DRAW_STYLE.dash;
  return { color, width, dash };
}

function sanitizeExtend(raw: unknown): TrendExtend {
  return raw === "left" || raw === "right" || raw === "both" || raw === "none" ? raw : "none";
}

function parseJson(raw: string | null): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** Fill gaps and drop garbage. Missing fields keep the defaults. */
export function sanitizeChartPrefs(raw: unknown): ChartPrefs {
  const base = defaultChartPrefs();
  const src = asRecord(raw);
  const interval = typeof src.interval === "string" ? (resolveChartInterval(src.interval) ?? base.interval) : base.interval;
  let extendedHours = base.extendedHours;
  if (typeof src.extendedHours === "boolean") extendedHours = src.extendedHours;
  else if (src.extendedHours === "0") extendedHours = false;
  else if (src.extendedHours === "1") extendedHours = true;
  const list: ChartListTab = src.list === "watchlist" || src.list === "book" ? src.list : base.list;
  const changeMode: ChangeMode = src.changeMode === "dollars" || src.changeMode === "percent" ? src.changeMode : base.changeMode;
  let magnet = base.magnet;
  if (typeof src.magnet === "boolean") magnet = src.magnet;
  else if (src.magnet === "1") magnet = true;
  else if (src.magnet === "0") magnet = false;
  return {
    version: 1,
    indicators: src.indicators === undefined ? base.indicators : sanitizeIndicatorSettings(src.indicators),
    interval,
    extendedHours,
    list,
    changeMode,
    magnet,
    pen: src.pen === undefined ? base.pen : sanitizePen(src.pen),
    trendExtend: src.trendExtend === undefined ? base.trendExtend : sanitizeExtend(src.trendExtend),
  };
}

function legacyPrefs(storage: Pick<PrefsStorage, "getItem">): unknown {
  return {
    indicators: parseJson(storage.getItem(INDICATOR_SETTINGS_KEY)),
    interval: storage.getItem(CHART_INTERVAL_STORAGE_KEY) ?? undefined,
    extendedHours: storage.getItem(EXTENDED_HOURS_STORAGE_KEY) ?? undefined,
    list: storage.getItem(CHART_LIST_STORAGE_KEY) ?? undefined,
    changeMode: storage.getItem(CHANGE_MODE_STORAGE_KEY) ?? undefined,
    magnet: storage.getItem(MAGNET_KEY) ?? undefined,
  };
}

/**
 * Prefer the versioned blob. When it is absent, fold in the older per-control keys
 * (indicators, interval, extended hours, list, change mode, magnet).
 */
export function readChartPrefs(storage: Pick<PrefsStorage, "getItem">): ChartPrefs {
  const saved = parseJson(storage.getItem(CHART_PREFS_KEY));
  if (saved !== undefined) return sanitizeChartPrefs(saved);
  return sanitizeChartPrefs(legacyPrefs(storage));
}

export function writeChartPrefs(storage: Pick<PrefsStorage, "setItem">, prefs: ChartPrefs): void {
  storage.setItem(CHART_PREFS_KEY, JSON.stringify(sanitizeChartPrefs(prefs)));
}
