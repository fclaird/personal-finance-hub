import { parseDrawingDocument, type Drawing, type DrawingDocument, type TrendExtend } from "@/lib/charts/drawings";
import { resolveChartInterval } from "@/lib/charts/intervals";

import { isPhoneInterval, type PhoneInterval } from "@/lib/phoneCharts/protocol";

export const PHONE_INTERVAL_KEY = "fh.phone.interval.v1";
export const PHONE_SMA_KEY = "fh.phone.sma.v1";
export const PHONE_EXTEND_KEY = "fh.phone.extend.v1";
export const PHONE_LIST_KEY = "fh.phone.list.v1";
export const PHONE_SYMBOL_KEY = "fh.phone.symbol.v1";
export const PHONE_DRAW_KEY = "fh.phone.drawings.v1";
export const PHONE_DESKTOP_LINES_KEY = "fh.phone.desktopLines.v1";
export const PHONE_ICHIMOKU_KEY = "fh.phone.ichimoku.v1";
export const PHONE_SCREEN_KEY = "fh.phone.screen.v1";
export const PHONE_VOLUME_KEY = "fh.phone.volume.v1";
export const PHONE_STRIKES_KEY = "fh.phone.strikes.v1";
export const PHONE_PATTERNS_KEY = "fh.phone.patterns.v1";

type Storage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const EXTEND: readonly TrendExtend[] = ["none", "left", "right", "both"];

export function readPhoneInterval(storage: Storage): PhoneInterval {
  const resolved = resolveChartInterval(storage.getItem(PHONE_INTERVAL_KEY) ?? "");
  return resolved && isPhoneInterval(resolved) ? resolved : "1d";
}

export function writePhoneInterval(storage: Storage, interval: PhoneInterval): void {
  storage.setItem(PHONE_INTERVAL_KEY, interval);
}

export function readPhoneSma(storage: Storage, count = 4): boolean[] {
  const n = Math.min(8, Math.max(1, count));
  const fallback = Array.from({ length: n }, () => true);
  const raw = storage.getItem(PHONE_SMA_KEY);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return fallback;
    return fallback.map((item, index) => (typeof parsed[index] === "boolean" ? parsed[index] : item));
  } catch {
    return fallback;
  }
}

export function writePhoneSma(storage: Storage, visible: readonly boolean[]): void {
  storage.setItem(PHONE_SMA_KEY, JSON.stringify(visible.slice(0, 8)));
}

export function readPhoneDesktopLines(storage: Storage): boolean {
  return storage.getItem(PHONE_DESKTOP_LINES_KEY) !== "0";
}

export function writePhoneDesktopLines(storage: Storage, visible: boolean): void {
  storage.setItem(PHONE_DESKTOP_LINES_KEY, visible ? "1" : "0");
}

/** Volume profile. Unset stays on. */
export function readPhoneVolume(storage: Storage): boolean {
  return storage.getItem(PHONE_VOLUME_KEY) !== "0";
}

export function writePhoneVolume(storage: Storage, visible: boolean): void {
  storage.setItem(PHONE_VOLUME_KEY, visible ? "1" : "0");
}

/** Option strikes and average-cost line. Unset stays on. */
export function readPhoneStrikes(storage: Storage): boolean {
  return storage.getItem(PHONE_STRIKES_KEY) !== "0";
}

export function writePhoneStrikes(storage: Storage, visible: boolean): void {
  storage.setItem(PHONE_STRIKES_KEY, visible ? "1" : "0");
}

/** Chart patterns. Unset stays off. */
export function readPhonePatterns(storage: Storage): boolean {
  return storage.getItem(PHONE_PATTERNS_KEY) === "1";
}

export function writePhonePatterns(storage: Storage, visible: boolean): void {
  storage.setItem(PHONE_PATTERNS_KEY, visible ? "1" : "0");
}

/** Phone Cloud toggle. Unset falls back to the synced desktop Ichimoku visibility. */
export function readPhoneIchimoku(storage: Storage, desktopVisible: boolean): boolean {
  const raw = storage.getItem(PHONE_ICHIMOKU_KEY);
  if (raw === "1") return true;
  if (raw === "0") return false;
  return desktopVisible;
}

export function writePhoneIchimoku(storage: Storage, visible: boolean): void {
  storage.setItem(PHONE_ICHIMOKU_KEY, visible ? "1" : "0");
}

export function phoneIchimokuStored(storage: Storage): boolean {
  const raw = storage.getItem(PHONE_ICHIMOKU_KEY);
  return raw === "1" || raw === "0";
}

export function readPhoneExtend(storage: Storage): TrendExtend {
  const raw = storage.getItem(PHONE_EXTEND_KEY);
  return EXTEND.includes(raw as TrendExtend) ? (raw as TrendExtend) : "none";
}

export function writePhoneExtend(storage: Storage, extend: TrendExtend): void {
  storage.setItem(PHONE_EXTEND_KEY, extend);
}

export function readPhoneList(storage: Storage): "book" | "watchlist" {
  return storage.getItem(PHONE_LIST_KEY) === "watchlist" ? "watchlist" : "book";
}

export function writePhoneList(storage: Storage, list: "book" | "watchlist"): void {
  storage.setItem(PHONE_LIST_KEY, list);
}

export function readPhoneSymbol(storage: Storage): string | null {
  const raw = storage.getItem(PHONE_SYMBOL_KEY);
  return raw && raw.trim() ? raw.trim().toUpperCase() : null;
}

export function writePhoneSymbol(storage: Storage, symbol: string): void {
  storage.setItem(PHONE_SYMBOL_KEY, symbol);
}

export function readPhoneScreen(storage: Storage): "chart" | "brief" {
  return storage.getItem(PHONE_SCREEN_KEY) === "chart" ? "chart" : "brief";
}

export function writePhoneScreen(storage: Storage, screen: "chart" | "brief"): void {
  storage.setItem(PHONE_SCREEN_KEY, screen);
}

function readDrawMap(storage: Storage): Record<string, DrawingDocument> {
  const raw = storage.getItem(PHONE_DRAW_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, DrawingDocument> = {};
    for (const [symbol, value] of Object.entries(parsed)) {
      const doc = parseDrawingDocument(value);
      if (!doc) continue;
      out[symbol] = { ...doc, drawings: doc.drawings.filter((drawing) => drawing.type === "trend") };
    }
    return out;
  } catch {
    return {};
  }
}

export function readPhoneDrawings(storage: Storage, symbol: string): Drawing[] {
  return readDrawMap(storage)[symbol]?.drawings ?? [];
}

export function writePhoneDrawings(storage: Storage, symbol: string, drawings: readonly Drawing[]): void {
  const map = readDrawMap(storage);
  map[symbol] = {
    version: 1,
    locked: false,
    hidden: false,
    drawings: drawings.filter((drawing): drawing is Drawing & { type: "trend" } => drawing.type === "trend"),
  };
  storage.setItem(PHONE_DRAW_KEY, JSON.stringify(map));
}
