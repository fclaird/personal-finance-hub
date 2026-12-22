export type MarketSurgeSettings = {
  stats: boolean;
  rs: boolean;
  earnings: boolean;
  volume: boolean;
  swings: boolean;
  pivot: boolean;
};

export const DEFAULT_MARKET_SURGE: MarketSurgeSettings = {
  stats: true,
  rs: true,
  earnings: true,
  volume: true,
  swings: true,
  pivot: true,
};

export const MARKET_SURGE_KEYS = ["stats", "rs", "earnings", "volume", "swings", "pivot"] as const;

export type MarketSurgeKey = (typeof MARKET_SURGE_KEYS)[number];

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function sanitizeMarketSurgeSettings(raw: unknown): MarketSurgeSettings {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    stats: flag(src.stats, DEFAULT_MARKET_SURGE.stats),
    rs: flag(src.rs, DEFAULT_MARKET_SURGE.rs),
    earnings: flag(src.earnings, DEFAULT_MARKET_SURGE.earnings),
    volume: flag(src.volume, DEFAULT_MARKET_SURGE.volume),
    swings: flag(src.swings, DEFAULT_MARKET_SURGE.swings),
    pivot: flag(src.pivot, DEFAULT_MARKET_SURGE.pivot),
  };
}

export function patchMarketSurgeSettings(
  current: MarketSurgeSettings,
  patch: Partial<MarketSurgeSettings>,
): MarketSurgeSettings {
  return sanitizeMarketSurgeSettings({ ...current, ...patch });
}
