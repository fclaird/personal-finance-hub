import { patternIsMuted, visibleMutedPatterns, type PatternMuteState } from "@/lib/charts/patternMute";
import type { ChartPattern } from "@/lib/charts/patterns";

export function clampPatternIndex(index: number, count: number): number {
  if (!(count > 0) || !Number.isFinite(index)) return 0;
  return Math.min(Math.max(0, Math.trunc(index)), count - 1);
}

export function stepPatternIndex(index: number, count: number, delta: number): number {
  if (!(count > 0)) return 0;
  const current = clampPatternIndex(index, count);
  const step = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  return (current + step + count * 8) % count;
}

export function steppableChartPatterns<T extends Pick<ChartPattern, "id" | "kind">>(
  patterns: readonly T[],
  mute: PatternMuteState,
): T[] {
  return visibleMutedPatterns(patterns, mute);
}

export function activeChartPattern<T>(patterns: readonly T[], index: number): T | null {
  if (patterns.length === 0) return null;
  return patterns[clampPatternIndex(index, patterns.length)] ?? null;
}

export function patternStepperLabel(index: number, count: number): string {
  if (!(count > 0)) return "0/0";
  return `${clampPatternIndex(index, count) + 1}/${count}`;
}

/** After muting the active detection, land on the next remaining candidate. */
export function indexAfterPatternMute(
  before: readonly Pick<ChartPattern, "id" | "kind">[],
  after: readonly Pick<ChartPattern, "id" | "kind">[],
  mutedIndex: number,
  mute: PatternMuteState,
): number {
  if (after.length === 0) return 0;
  const current = before[clampPatternIndex(mutedIndex, before.length)];
  if (mute.showMuted && current) {
    const start = clampPatternIndex(mutedIndex, before.length);
    for (let offset = 1; offset <= before.length; offset++) {
      const candidate = before[(start + offset) % before.length]!;
      if (!patternIsMuted(candidate, mute)) {
        const next = after.findIndex((pattern) => pattern.id === candidate.id);
        if (next >= 0) return next;
      }
    }
  }
  const keptId = after[clampPatternIndex(mutedIndex, after.length)]?.id;
  if (keptId) {
    const found = after.findIndex((pattern) => pattern.id === keptId);
    if (found >= 0) return found;
  }
  return clampPatternIndex(mutedIndex, after.length);
}
