export const PATTERN_CALLOUT_PREFS_KEY = "fh.chart.patternCallouts.v1";

export type PatternCalloutPrefs = {
  hidden: boolean;
};

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const EMPTY: PatternCalloutPrefs = { hidden: false };

export function emptyPatternCalloutPrefs(): PatternCalloutPrefs {
  return { hidden: false };
}

export function readPatternCalloutPrefs(storage: Pick<StorageLike, "getItem"> | null | undefined): PatternCalloutPrefs {
  if (!storage) return emptyPatternCalloutPrefs();
  try {
    const raw = storage.getItem(PATTERN_CALLOUT_PREFS_KEY);
    if (!raw) return emptyPatternCalloutPrefs();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return emptyPatternCalloutPrefs();
    return { hidden: (parsed as Record<string, unknown>).hidden === true };
  } catch {
    return emptyPatternCalloutPrefs();
  }
}

export function writePatternCalloutPrefs(
  storage: Pick<StorageLike, "setItem"> | null | undefined,
  prefs: PatternCalloutPrefs,
): void {
  if (!storage) return;
  storage.setItem(PATTERN_CALLOUT_PREFS_KEY, JSON.stringify({ hidden: Boolean(prefs.hidden) }));
}

const listeners = new Set<() => void>();

export function subscribePatternCalloutPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function patternCalloutPrefsSnapshot(): string {
  if (typeof window === "undefined") return JSON.stringify(EMPTY);
  return JSON.stringify(readPatternCalloutPrefs(window.localStorage));
}

export function commitPatternCalloutPrefs(prefs: PatternCalloutPrefs): void {
  if (typeof window === "undefined") return;
  writePatternCalloutPrefs(window.localStorage, prefs);
  for (const listener of listeners) listener();
}
