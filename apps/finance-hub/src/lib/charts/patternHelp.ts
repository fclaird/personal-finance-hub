import { formatPx } from "@/lib/charts/format";
import {
  PATTERN_FIT_GEOMETRY_WEIGHT,
  PATTERN_FIT_RECENCY_WEIGHT,
  PATTERN_FIT_VOLUME_WEIGHT,
  patternBadgeLabel,
  patternDirection,
  patternFitScore,
  patternIsBearish,
  patternLabel,
  type ChartPattern,
  type PatternKind,
  type PatternPivot,
  type PatternStatus,
} from "@/lib/charts/patterns";
import type { ChartTime } from "@/lib/charts/types";

export type PatternBias =
  | "Bullish continuation"
  | "Bullish reversal"
  | "Bearish reversal"
  | "Bearish continuation"
  | "Neutral while forming"
  | "Bullish breakout"
  | "Bearish breakout";

export type PatternHelpSection = {
  title: string;
  body: string;
};

export type PatternHelpCard = {
  title: string;
  bias: PatternBias;
  status: "Developing" | "Forming" | "Triggered";
  score: string;
  fit: string;
  why: string;
  expects: string;
  reliability: string;
  fitNote: string;
  historical: string | null;
  badge: string;
  shapeFlags: string[];
  callouts: string[];
};

const BIAS: Record<PatternKind, PatternBias> = {
  "cup-handle": "Bullish continuation",
  "head-shoulders": "Bearish reversal",
  "inverse-head-shoulders": "Bullish reversal",
  "double-top": "Bearish reversal",
  "double-bottom": "Bullish reversal",
  "ascending-triangle": "Bullish continuation",
  "descending-triangle": "Bearish continuation",
  "symmetrical-triangle": "Neutral while forming",
  "bull-flag": "Bullish continuation",
  "bear-flag": "Bearish continuation",
  "flat-base": "Neutral while forming",
};

const VOLUME_PLAIN: Record<string, string> = {
  "Volume unconfirmed": "Volume has not confirmed this pattern yet.",
  "Volume dry-up": "Volume dried up while the pattern formed, which is typical of a quiet pause.",
  "Dry-up then breakout volume": "Volume dried up during the pause, then expanded on the breakout.",
  "Breakout volume expansion": "Volume expanded on the breakout, which supports the move.",
};

export const PATTERN_FIT_DISCLAIMER = "This is a shape-fit score, not a guaranteed win rate.";

export function patternBias(kind: PatternKind, pattern?: Pick<ChartPattern, "kind" | "direction" | "status" | "target" | "breakout">): PatternBias {
  if (pattern && (kind === "symmetrical-triangle" || kind === "flat-base")) {
    const direction = patternDirection({ ...pattern, kind });
    if (direction === "bullish") return "Bullish breakout";
    if (direction === "bearish") return "Bearish breakout";
    return "Neutral while forming";
  }
  return BIAS[kind];
}

export function patternHelpTitle(
  kind: PatternKind,
  pattern?: Pick<ChartPattern, "kind" | "direction" | "status" | "target" | "breakout">,
): string {
  return `${patternLabel(kind)} · ${patternBias(kind, pattern)}`;
}

export function patternStatusLabel(status: PatternStatus): "Developing" | "Forming" | "Triggered" {
  if (status === "triggered") return "Triggered";
  if (status === "developing") return "Developing";
  return "Forming";
}

export function patternScoreText(score: number): string {
  if (!Number.isFinite(score)) return "—";
  return score.toFixed(2);
}

export function patternVolumePlain(note: string | null | undefined): string | null {
  if (!note) return null;
  return VOLUME_PLAIN[note] ?? note;
}

export function patternTargetHelpText(
  pattern: Pick<ChartPattern, "kind" | "target" | "targetPct" | "targetReached">,
): string {
  const price = `$${formatPx(pattern.target)}`;
  if (pattern.targetReached) return `${price} (already reached)`;
  const pct = `${pattern.targetPct >= 0 ? "+" : ""}${pattern.targetPct.toFixed(1)}%`;
  return `${price} (${pct})`;
}

export function formatPatternDate(time: ChartTime): string {
  if (typeof time === "number" && Number.isFinite(time)) {
    const ms = time < 1e12 ? time * 1000 : time;
    return new Date(ms).toISOString().slice(0, 10);
  }
  const text = String(time);
  return text.length >= 10 ? text.slice(0, 10) : text;
}

function px(value: number): string {
  return `$${formatPx(value)}`;
}

function pivotText(pivot: PatternPivot | undefined, fallbackPrice?: number, fallbackTime?: ChartTime): string {
  const price = pivot?.price ?? fallbackPrice;
  const time = pivot?.time ?? fallbackTime;
  if (price == null || !Number.isFinite(price)) return "an unmarked pivot";
  return time != null ? `${px(price)} on ${formatPatternDate(time)}` : px(price);
}

function pct(part: number, whole: number): string | null {
  if (!(whole > 0) || !Number.isFinite(part)) return null;
  return `${((part / whole) * 100).toFixed(1)}%`;
}

function volumeSentence(note: string | null): string {
  return patternVolumePlain(note) ?? "No volume note was stored for this pattern.";
}

export function patternWhyDrawn(pattern: ChartPattern): string {
  const volume = volumeSentence(pattern.volumeNote);
  if (pattern.kind === "cup-handle") {
    const left = pattern.pivots[0];
    const cup = pattern.pivots[1];
    const right = pattern.pivots[2];
    const handle = pattern.pivots[3];
    const rim = pattern.breakout;
    const depthPct = cup && rim > 0 ? (rim - cup.price) / rim : null;
    const depth = depthPct != null ? `${(depthPct * 100).toFixed(1)}%` : null;
    const rimGap = left && right && rim > 0 ? pct(Math.abs(left.price - right.price), rim) : null;
    const meta = pattern.cupHandle;
    const bits = [
      meta
        ? `Left rim ${px(meta.leftRim.price)} on ${formatPatternDate(meta.leftRim.time)}, cup low ${px(meta.cupLow.price)} on ${formatPatternDate(meta.cupLow.time)} (${(meta.cupLow.depthPct * 100).toFixed(1)}% depth), right rim ${px(meta.rightRim.price)} on ${formatPatternDate(meta.rightRim.time)}, handle low ${px(meta.handleLow.price)} on ${formatPatternDate(meta.handleLow.time)} (${(meta.handleLow.pullbackPct * 100).toFixed(1)}% pullback).`
        : `Left rim ${pivotText(left)}, cup low ${pivotText(cup)}, right rim ${pivotText(right)}, handle low ${pivotText(handle)}.`,
      meta?.baseDuration.label ? `${meta.baseDuration.label}.` : null,
      ...(meta?.notes ?? []),
      depth && !meta ? `Cup depth is ${depth} of the rim.` : null,
      depthPct != null && depthPct > 0.4
        ? `Deep high-beta base (${Math.round(depthPct * 100)}%) — watch for overhead supply near the rim.`
        : null,
      rimGap ? `The two rims sit ${rimGap} apart.` : null,
      volume,
    ];
    return bits.filter(Boolean).join(" ");
  }
  if (pattern.kind === "head-shoulders" || pattern.kind === "inverse-head-shoulders") {
    const left = pattern.pivots[0];
    const n1 = pattern.pivots[1];
    const head = pattern.pivots[2];
    const n2 = pattern.pivots[3];
    const right = pattern.pivots[4];
    const shoulderGap =
      left && right ? pct(Math.abs(left.price - right.price), Math.max(left.price, right.price)) : null;
    const inverse = pattern.kind === "inverse-head-shoulders";
    const bits = [
      inverse
        ? `Left shoulder ${pivotText(left)}, lower head ${pivotText(head)}, right shoulder ${pivotText(right)}.`
        : `Left shoulder ${pivotText(left)}, higher head ${pivotText(head)}, right shoulder ${pivotText(right)}.`,
      `Neckline runs from ${pivotText(n1)} to ${pivotText(n2)}.`,
      shoulderGap ? `The shoulders sit ${shoulderGap} apart.` : null,
      volume,
    ];
    return bits.filter(Boolean).join(" ");
  }
  if (
    pattern.kind === "ascending-triangle" ||
    pattern.kind === "descending-triangle" ||
    pattern.kind === "symmetrical-triangle"
  ) {
    const highs = pattern.pivots.filter((pivot) => pivot.kind === "high");
    const lows = pattern.pivots.filter((pivot) => pivot.kind === "low");
    const firstHigh = highs[0];
    const lastHigh = highs[highs.length - 1];
    const firstLow = lows[0];
    const lastLow = lows[lows.length - 1];
    const bits = [
      pattern.kind === "ascending-triangle"
        ? `Flat resistance near ${pivotText(firstHigh)} with later tests around ${pivotText(lastHigh)}. Rising support runs from ${pivotText(firstLow)} to ${pivotText(lastLow)}.`
        : pattern.kind === "descending-triangle"
          ? `Flat support near ${pivotText(firstLow)} with later tests around ${pivotText(lastLow)}. Falling resistance runs from ${pivotText(firstHigh)} to ${pivotText(lastHigh)}.`
          : `Falling resistance from ${pivotText(firstHigh)} to ${pivotText(lastHigh)} and rising support from ${pivotText(firstLow)} to ${pivotText(lastLow)} converge as the coil tightens.`,
      `The range contracted in log-price space into the apex, with ${highs.length} resistance touch${highs.length === 1 ? "" : "es"} and ${lows.length} support touch${lows.length === 1 ? "" : "es"}.`,
      volume,
    ];
    return bits.filter(Boolean).join(" ");
  }
  if (pattern.kind === "bull-flag" || pattern.kind === "bear-flag") {
    const poleStart = pattern.pivots[0];
    const poleEnd = pattern.pivots[1];
    const flagHigh = pattern.pivots[2];
    const flagLow = pattern.pivots[3];
    const pole =
      poleStart && poleEnd ? pct(Math.abs(poleEnd.price - poleStart.price), poleStart.price) : null;
    const bits = [
      pattern.kind === "bull-flag"
        ? `Flagpole ran from ${pivotText(poleStart)} to ${pivotText(poleEnd)}. The flag then drifted in a tight channel between ${pivotText(flagHigh)} and ${pivotText(flagLow)}.`
        : `Flagpole dropped from ${pivotText(poleStart)} to ${pivotText(poleEnd)}. The flag then drifted in a tight channel between ${pivotText(flagLow)} and ${pivotText(flagHigh)}.`,
      pole ? `The pole measured ${pole} in price.` : null,
      volume,
    ];
    return bits.filter(Boolean).join(" ");
  }
  if (pattern.kind === "flat-base") {
    const high = pattern.pivots.find((pivot) => pivot.kind === "high") ?? pattern.pivots[0];
    const low = pattern.pivots.find((pivot) => pivot.kind === "low") ?? pattern.pivots[1];
    const depth = high && low && high.price > 0 ? pct(high.price - low.price, high.price) : null;
    const bits = [
      `Horizontal box with resistance near ${pivotText(high)} and support near ${pivotText(low)}.`,
      depth ? `The base depth is ${depth} of the ceiling, inside the 15–20% log-price cap.` : null,
      volume,
    ];
    return bits.filter(Boolean).join(" ");
  }
  const first = pattern.pivots[0];
  const neck = pattern.pivots[1];
  const second = pattern.pivots[2];
  const twinGap =
    first && second ? pct(Math.abs(first.price - second.price), Math.max(first.price, second.price)) : null;
  const peak =
    first && second
      ? pattern.kind === "double-bottom"
        ? Math.min(first.price, second.price)
        : Math.max(first.price, second.price)
      : first?.price;
  const height = peak && neck ? pct(Math.abs(peak - neck.price), peak) : null;
  if (pattern.kind === "double-bottom") {
    return [
      `First low ${pivotText(first)}, bounce high ${pivotText(neck)}, second low ${pivotText(second)}.`,
      twinGap ? `The two lows sit ${twinGap} apart.` : null,
      height ? `The bounce is ${height} of the lows.` : null,
      volume,
    ]
      .filter(Boolean)
      .join(" ");
  }
  return [
    `First high ${pivotText(first)}, dip low ${pivotText(neck)}, second high ${pivotText(second)}.`,
    twinGap ? `The two highs sit ${twinGap} apart.` : null,
    height ? `The dip is ${height} of the highs.` : null,
    volume,
  ]
    .filter(Boolean)
    .join(" ");
}

function breakoutLineName(kind: PatternKind): string {
  if (kind === "cup-handle") return "rim";
  if (kind === "ascending-triangle" || kind === "flat-base" || kind === "bull-flag" || kind === "symmetrical-triangle") {
    return "breakout line";
  }
  if (kind === "descending-triangle" || kind === "bear-flag") return "breakout line";
  return "neckline";
}

export function patternExpects(pattern: ChartPattern): string {
  const bias = patternDirection(pattern);
  const forming = pattern.status !== "triggered";
  const trigger = px(pattern.breakout);
  const target = patternTargetHelpText(pattern);
  const fail = px(pattern.invalidation);
  const line = breakoutLineName(pattern.kind);
  if (pattern.status === "developing") {
    const next = pattern.nextHint?.trim();
    return next
      ? `${next} The measured-move target is ${target} if the setup completes and confirms.`
      : `This setup is still developing. A candle closing past the yellow dashed ${line} at ${trigger} is what confirms it. The measured-move target is ${target}. The setup fails at ${fail}.`;
  }
  if (bias === "neutral") {
    return `This coil is still forming and has no direction yet. A candle closing above the yellow dashed ${line} at ${trigger} confirms a bullish breakout; a close below ${fail} confirms a bearish breakout. Either close is what flips Forming to Triggered. Acting before that close is anticipating a Forming setup. Standard confirmation waits for a close past the breakout line, or a retest of it afterward. The measured-move target is ${target} if the upside break comes first. The setup fails back through the opposite side of the range.`;
  }
  const bearish = patternIsBearish(pattern);
  const direction = bearish ? "a downside move" : "an upside move";
  const closeSide = bearish ? "below" : "above";
  const confirm = `A candle closing ${closeSide} the yellow dashed ${line} at ${trigger} is what confirms the breakout and flips Forming to Triggered.`;
  const timing =
    "Acting before that close is anticipating a Forming setup. Standard confirmation waits for a close past the neckline, or a retest of it afterward.";
  if (forming) {
    return `This setup looks for ${direction}. It stays unconfirmed until that close. ${confirm} ${timing} The measured-move target is ${target}. The setup fails at ${fail}.`;
  }
  return `Price already closed ${closeSide} the ${line} at ${trigger}, so this setup is Triggered and still looks for ${direction}. A retest of that ${line} afterward is the usual follow-through check. The measured-move target is ${target}. The setup fails at ${fail}.`;
}

export type PatternAlertTone = "bullish" | "bearish" | "neutral";

export function patternAlertTone(
  direction: string | null | undefined,
  target?: number,
  breakout?: number,
): PatternAlertTone {
  if (direction === "neutral") return "neutral";
  if (direction === "bearish") return "bearish";
  if (direction === "bullish") return "bullish";
  if (typeof target === "number" && typeof breakout === "number" && Number.isFinite(target) && Number.isFinite(breakout)) {
    if (target < breakout) return "bearish";
    if (target > breakout) return "bullish";
  }
  return "neutral";
}

export function patternAlertsForSymbol<T extends { symbol: string }>(alerts: readonly T[], symbol: string | null | undefined): T[] {
  const key = (symbol ?? "").trim().toUpperCase();
  if (!key) return [];
  return alerts.filter((alert) => alert.symbol.trim().toUpperCase() === key);
}

export function patternAlertFlashBySymbol(
  alerts: readonly { symbol: string; direction?: string; target?: number; breakout?: number }[],
): Record<string, PatternAlertTone> {
  const out: Record<string, PatternAlertTone> = {};
  for (const alert of alerts) {
    const symbol = alert.symbol.trim().toUpperCase();
    if (!symbol || out[symbol]) continue;
    out[symbol] = patternAlertTone(alert.direction, alert.target, alert.breakout);
  }
  return out;
}

export function patternVolatilityLine(pattern: Pick<ChartPattern, "volatilityScale" | "atrPct">): string | null {
  const k = pattern.volatilityScale;
  const atr = pattern.atrPct;
  if (typeof k !== "number" || !Number.isFinite(k) || typeof atr !== "number" || !Number.isFinite(atr)) return null;
  return `Volatility scale ${k.toFixed(1)}× (${(atr * 100).toFixed(1)}% ATR)`;
}

export function patternReliability(pattern: ChartPattern): string {
  const fit = patternFitScore(pattern.score);
  const mix = `This Fit Score mixes ${Math.round(PATTERN_FIT_GEOMETRY_WEIGHT * 100)}% geometry, ${Math.round(PATTERN_FIT_VOLUME_WEIGHT * 100)}% volume, and ${Math.round(PATTERN_FIT_RECENCY_WEIGHT * 100)}% recency. It is a shape-fit score, not a guessed win rate.`;
  const vol = patternVolatilityLine(pattern);
  const volBit = vol ? ` ${vol}.` : "";
  if (!pattern.fit) {
    return `Pattern Fit ${fit}. ${mix}${volBit}`;
  }
  return `Pattern Fit ${fit}. Geometry ${patternFitScore(pattern.fit.geometry)}, volume ${patternFitScore(pattern.fit.volume)}, recency ${patternFitScore(pattern.fit.recency)}. ${mix}${volBit}`;
}

export function patternHistoricalNote(pattern: ChartPattern): string | null {
  if (pattern.invalidatedAfter) {
    const when = pattern.invalidatedTime != null ? formatPatternDate(pattern.invalidatedTime) : "a later bar";
    return `Historical example: broke invalidation on ${when}.`;
  }
  if (pattern.targetReached) {
    const when = pattern.targetReachedTime != null ? formatPatternDate(pattern.targetReachedTime) : "a later bar";
    return `Historical example: reached target on ${when}.`;
  }
  return null;
}

export type PatternSignalCard = {
  kicker: string;
  formation: string;
  direction: PatternBias;
  breakoutLabel: string;
  breakout: string;
  target: string;
  invalidation: string;
  timing: string;
};

export function patternSignalTiming(pattern: Pick<ChartPattern, "barsSinceTrigger">): string {
  if (pattern.barsSinceTrigger == null) return "Triggered";
  if (pattern.barsSinceTrigger === 0) return "Triggered this bar";
  return `Triggered ${pattern.barsSinceTrigger} bar${pattern.barsSinceTrigger === 1 ? "" : "s"} ago`;
}

export function patternSignalCard(pattern: ChartPattern): PatternSignalCard {
  return {
    kicker: "NEW SIGNAL",
    formation: patternLabel(pattern.kind),
    direction: patternBias(pattern.kind, pattern),
    breakoutLabel: pattern.kind === "cup-handle" ? "Rim / breakout" : "Breakout",
    breakout: px(pattern.breakout),
    target: patternTargetHelpText(pattern),
    invalidation: px(pattern.invalidation),
    timing: patternSignalTiming(pattern),
  };
}

export const PATTERN_ALERT_DISMISS_KEY = "fh.chart.patternSignal.dismissed.v1";

export function patternAlertDismissId(ticker: string, patternId: string): string {
  return `${ticker.trim().toUpperCase()}:${patternId}`;
}

export function readDismissedPatternAlerts(storage: Pick<Storage, "getItem"> | null | undefined): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(PATTERN_ALERT_DISMISS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}

export function writeDismissedPatternAlerts(
  storage: Pick<Storage, "setItem"> | null | undefined,
  ids: readonly string[],
): void {
  if (!storage) return;
  storage.setItem(PATTERN_ALERT_DISMISS_KEY, JSON.stringify([...new Set(ids)]));
}

const dismissListeners = new Set<() => void>();

export function subscribeDismissedPatternAlerts(listener: () => void): () => void {
  dismissListeners.add(listener);
  return () => {
    dismissListeners.delete(listener);
  };
}

export function dismissedPatternAlertsSnapshot(): string {
  if (typeof window === "undefined") return "";
  return readDismissedPatternAlerts(window.sessionStorage).join("\n");
}

export function dismissPatternAlert(id: string): void {
  if (typeof window === "undefined") return;
  const next = readDismissedPatternAlerts(window.sessionStorage);
  if (!next.includes(id)) next.push(id);
  writeDismissedPatternAlerts(window.sessionStorage, next);
  for (const listener of dismissListeners) listener();
}

export function patternShapeFlagLines(pattern: Pick<ChartPattern, "shapeFlags">): string[] {
  return (pattern.shapeFlags ?? []).filter((flag) => flag.trim().length > 0);
}

export function patternCalloutLines(pattern: ChartPattern): string[] {
  if (pattern.kind === "double-bottom" || pattern.kind === "double-top") {
    const first = pattern.pivots[0];
    const neck = pattern.pivots[1];
    const second = pattern.pivots[2];
    const peak =
      first && second
        ? pattern.kind === "double-bottom"
          ? Math.min(first.price, second.price)
          : Math.max(first.price, second.price)
        : first?.price;
    const depth = peak && neck && peak > 0 ? `${((Math.abs(peak - neck.price) / peak) * 100).toFixed(1)}%` : null;
    return [
      first ? `Extreme 1 ${pivotText(first)}` : null,
      neck ? `${pattern.kind === "double-bottom" ? "Peak / Neckline" : "Trough / Neckline"} ${pivotText(neck)}${depth ? ` · depth ${depth}` : ""}` : null,
      second ? `Extreme 2 ${pivotText(second)}` : null,
    ].filter((line): line is string => Boolean(line));
  }
  if (pattern.kind === "head-shoulders" || pattern.kind === "inverse-head-shoulders") {
    return [
      pattern.pivots[0] ? `Left Shoulder ${pivotText(pattern.pivots[0])}` : null,
      pattern.pivots[2] ? `Head ${pivotText(pattern.pivots[2])}` : null,
      pattern.pivots[4] ? `Right Shoulder ${pivotText(pattern.pivots[4])}` : null,
      `Neckline ${pivotText(pattern.pivots[1], pattern.neckline.start.price, pattern.neckline.start.time)}`,
    ].filter((line): line is string => Boolean(line));
  }
  if (
    pattern.kind === "ascending-triangle" ||
    pattern.kind === "descending-triangle" ||
    pattern.kind === "symmetrical-triangle"
  ) {
    const highs = pattern.pivots.filter((pivot) => pivot.kind === "high");
    const lows = pattern.pivots.filter((pivot) => pivot.kind === "low");
    return [
      highs[0] ? `First resistance ${pivotText(highs[0])}` : null,
      highs[highs.length - 1] ? `Last resistance ${pivotText(highs[highs.length - 1])}` : null,
      lows[0] ? `First support ${pivotText(lows[0])}` : null,
      lows[lows.length - 1] ? `Last support ${pivotText(lows[lows.length - 1])}` : null,
    ].filter((line): line is string => Boolean(line));
  }
  if (pattern.kind === "bull-flag" || pattern.kind === "bear-flag") {
    return [
      pattern.pivots[0] ? `Pole start ${pivotText(pattern.pivots[0])}` : null,
      pattern.pivots[1] ? `${pattern.kind === "bull-flag" ? "Pole top" : "Pole bottom"} ${pivotText(pattern.pivots[1])}` : null,
      pattern.pivots[2] ? `Flag high ${pivotText(pattern.pivots[2])}` : null,
      pattern.pivots[3] ? `Flag low ${pivotText(pattern.pivots[3])}` : null,
    ].filter((line): line is string => Boolean(line));
  }
  if (pattern.kind === "flat-base") {
    const high = pattern.pivots.find((pivot) => pivot.kind === "high") ?? pattern.pivots[0];
    const low = pattern.pivots.find((pivot) => pivot.kind === "low") ?? pattern.pivots[1];
    return [
      high ? `Ceiling ${pivotText(high)}` : null,
      low ? `Floor ${pivotText(low)}` : null,
      pattern.pivots[0] ? `First touch ${pivotText(pattern.pivots[0])}` : null,
      pattern.pivots[pattern.pivots.length - 1] ? `Last touch ${pivotText(pattern.pivots[pattern.pivots.length - 1])}` : null,
    ].filter((line): line is string => Boolean(line));
  }
  return pattern.pivots.map((pivot, index) => `Pivot ${index + 1} ${pivotText(pivot)}`);
}

export function patternHelpCard(pattern: ChartPattern): PatternHelpCard {
  return {
    title: patternHelpTitle(pattern.kind, pattern),
    bias: patternBias(pattern.kind, pattern),
    status: patternStatusLabel(pattern.status),
    score: patternScoreText(pattern.score),
    fit: patternFitScore(pattern.score),
    why: patternWhyDrawn(pattern),
    expects: patternExpects(pattern),
    reliability: patternReliability(pattern),
    fitNote: PATTERN_FIT_DISCLAIMER,
    historical: patternHistoricalNote(pattern),
    badge: patternBadgeLabel(pattern),
    shapeFlags: patternShapeFlagLines(pattern),
    callouts: patternCalloutLines(pattern),
  };
}

/** Keep a hover card inside the chart box so it never clips off an edge. */
export function placePatternTooltip(
  anchor: { x: number; y: number },
  popup: { width: number; height: number },
  viewport: { width: number; height: number },
  gap = 10,
  edge = 8,
): { left: number; top: number } {
  let left = anchor.x + gap;
  if (left + popup.width > viewport.width - edge) left = anchor.x - popup.width - gap;
  if (left < edge) left = edge;
  if (left + popup.width > viewport.width - edge) left = Math.max(edge, viewport.width - popup.width - edge);

  let top = anchor.y + gap;
  if (top + popup.height > viewport.height - edge) top = anchor.y - popup.height - gap;
  if (top < edge) top = edge;
  if (top + popup.height > viewport.height - edge) top = Math.max(edge, viewport.height - popup.height - edge);

  const maxLeft = Math.max(edge, viewport.width - popup.width - edge);
  const maxTop = Math.max(edge, viewport.height - popup.height - edge);
  return {
    left: Math.min(maxLeft, Math.max(edge, left)),
    top: Math.min(maxTop, Math.max(edge, top)),
  };
}
