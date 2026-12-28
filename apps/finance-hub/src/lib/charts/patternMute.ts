import { PATTERN_KINDS, isPatternKind, patternLabel, type ChartPattern, type PatternKind } from "@/lib/charts/patterns";

export const PATTERN_MUTE_KEY = "fh.chart.patternMute.v1";

export type PatternMuteState = {
  kinds: PatternKind[];
  ids: string[];
  showMuted: boolean;
};

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const EMPTY: PatternMuteState = { kinds: [], ids: [], showMuted: false };

export function emptyPatternMuteState(): PatternMuteState {
  return { kinds: [], ids: [], showMuted: false };
}

export function readPatternMuteState(storage: Pick<StorageLike, "getItem"> | null | undefined): PatternMuteState {
  if (!storage) return emptyPatternMuteState();
  try {
    const raw = storage.getItem(PATTERN_MUTE_KEY);
    if (!raw) return emptyPatternMuteState();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return emptyPatternMuteState();
    const row = parsed as Record<string, unknown>;
    const kinds = Array.isArray(row.kinds) ? row.kinds.filter((item): item is PatternKind => isPatternKind(item)) : [];
    const ids = Array.isArray(row.ids) ? row.ids.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
    return { kinds: [...new Set(kinds)], ids: [...new Set(ids)], showMuted: row.showMuted === true };
  } catch {
    return emptyPatternMuteState();
  }
}

export function writePatternMuteState(
  storage: Pick<StorageLike, "setItem"> | null | undefined,
  state: PatternMuteState,
): void {
  if (!storage) return;
  storage.setItem(
    PATTERN_MUTE_KEY,
    JSON.stringify({
      kinds: [...new Set(state.kinds)],
      ids: [...new Set(state.ids)],
      showMuted: Boolean(state.showMuted),
    }),
  );
}

export function patternIsMuted(
  pattern: Pick<ChartPattern, "id" | "kind">,
  state: PatternMuteState,
): boolean {
  return state.ids.includes(pattern.id) || state.kinds.includes(pattern.kind);
}

export function alertIsMuted(
  alert: { patternId: string; kind?: string; formation?: string },
  state: PatternMuteState,
): boolean {
  if (state.ids.some((id) => alert.patternId === id || alert.patternId.endsWith(`|${id}`) || alert.patternId.endsWith(id))) {
    return true;
  }
  if (alert.kind && isPatternKind(alert.kind) && state.kinds.includes(alert.kind)) return true;
  if (alert.formation) {
    return state.kinds.some((kind) => patternLabel(kind) === alert.formation);
  }
  return false;
}

export function visibleMutedPatterns<T extends Pick<ChartPattern, "id" | "kind">>(
  patterns: readonly T[],
  state: PatternMuteState,
): T[] {
  if (state.showMuted) return [...patterns];
  return patterns.filter((pattern) => !patternIsMuted(pattern, state));
}

export function visibleMutedAlerts<T extends { patternId: string; kind?: string; formation?: string }>(
  alerts: readonly T[],
  state: PatternMuteState,
): T[] {
  if (state.showMuted) return [...alerts];
  return alerts.filter((alert) => !alertIsMuted(alert, state));
}

export function toggleMutedKind(state: PatternMuteState, kind: PatternKind): PatternMuteState {
  const kinds = state.kinds.includes(kind) ? state.kinds.filter((item) => item !== kind) : [...state.kinds, kind];
  return { ...state, kinds };
}

export function toggleMutedId(state: PatternMuteState, id: string): PatternMuteState {
  const ids = state.ids.includes(id) ? state.ids.filter((item) => item !== id) : [...state.ids, id];
  return { ...state, ids };
}

export function mutePatternDetection(state: PatternMuteState, pattern: Pick<ChartPattern, "id" | "kind">): PatternMuteState {
  if (state.ids.includes(pattern.id)) return state;
  return { ...state, ids: [...state.ids, pattern.id] };
}

export function unmutePatternDetection(state: PatternMuteState, pattern: Pick<ChartPattern, "id" | "kind">): PatternMuteState {
  const ids = state.ids.filter((item) => item !== pattern.id);
  const kinds = state.kinds.filter((item) => item !== pattern.kind);
  return { ...state, ids, kinds };
}

export function togglePatternDetectionMute(
  state: PatternMuteState,
  pattern: Pick<ChartPattern, "id" | "kind">,
): PatternMuteState {
  return patternIsMuted(pattern, state) ? unmutePatternDetection(state, pattern) : mutePatternDetection(state, pattern);
}

export function mutedPatternKindOptions(): Array<{ kind: PatternKind; label: string }> {
  return PATTERN_KINDS.map((kind) => ({ kind, label: patternLabel(kind) }));
}

const listeners = new Set<() => void>();

export function subscribePatternMute(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function patternMuteSnapshot(): string {
  if (typeof window === "undefined") return JSON.stringify(EMPTY);
  return JSON.stringify(readPatternMuteState(window.localStorage));
}

export function commitPatternMuteState(state: PatternMuteState): void {
  if (typeof window === "undefined") return;
  writePatternMuteState(window.localStorage, state);
  for (const listener of listeners) listener();
}
