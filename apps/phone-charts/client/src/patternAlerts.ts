import type { PhonePatternAlert } from "@/lib/phoneCharts/protocol";

export const PHONE_PATTERN_DISMISS_KEY = "fh.phone.patternAlert.dismissed.v1";
export const PHONE_PATTERN_CLOSED_KEY = "fh.phone.patternAlert.closed.v1";

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function todayEt(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function readMap(storage: StorageLike, key: string): Record<string, string> {
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string") out[id] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function readClosed(storage: StorageLike): string[] {
  try {
    const raw = storage.getItem(PHONE_PATTERN_CLOSED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

export function visiblePhonePatternAlerts(
  alerts: readonly PhonePatternAlert[] | undefined,
  storage: StorageLike,
  today = todayEt(),
): PhonePatternAlert[] {
  if (!alerts || alerts.length === 0) return [];
  const dismissed = readMap(storage, PHONE_PATTERN_DISMISS_KEY);
  const closed = new Set(readClosed(storage));
  return alerts.filter((alert) => !closed.has(alert.patternId) && dismissed[alert.patternId] !== today);
}

export function dismissPhonePatternAlertToday(storage: StorageLike, patternId: string, today = todayEt()): void {
  const dismissed = readMap(storage, PHONE_PATTERN_DISMISS_KEY);
  dismissed[patternId] = today;
  storage.setItem(PHONE_PATTERN_DISMISS_KEY, JSON.stringify(dismissed));
}

export function closePhonePatternAlert(storage: StorageLike, patternId: string): void {
  const closed = readClosed(storage);
  if (!closed.includes(patternId)) closed.push(patternId);
  storage.setItem(PHONE_PATTERN_CLOSED_KEY, JSON.stringify(closed));
}

export function phoneAlertsForSymbol(alerts: readonly PhonePatternAlert[], symbol: string | null | undefined): PhonePatternAlert[] {
  const key = (symbol ?? "").trim().toUpperCase();
  if (!key) return [];
  return alerts.filter((alert) => alert.symbol.trim().toUpperCase() === key);
}

export function phoneAlertFlashBySymbol(
  alerts: readonly PhonePatternAlert[],
): Record<string, "bullish" | "bearish" | "neutral"> {
  const out: Record<string, "bullish" | "bearish" | "neutral"> = {};
  for (const alert of alerts) {
    const symbol = alert.symbol.trim().toUpperCase();
    if (!symbol || out[symbol]) continue;
    if (alert.direction === "neutral") out[symbol] = "neutral";
    else if (alert.direction === "bearish" || alert.target < alert.breakout) out[symbol] = "bearish";
    else if (alert.direction === "bullish" || alert.target > alert.breakout) out[symbol] = "bullish";
    else out[symbol] = "neutral";
  }
  return out;
}
