import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  PATTERN_FIT_DISCLAIMER,
  patternBias,
  patternExpects,
  patternHelpCard,
  patternHelpTitle,
  dismissPatternAlert,
  dismissedPatternAlertsSnapshot,
  patternAlertDismissId,
  patternAlertFlashBySymbol,
  patternAlertsForSymbol,
  patternAlertTone,
  patternReliability,
  patternVolatilityLine,
  patternSignalCard,
  patternTargetHelpText,
  patternVolumePlain,
  patternWhyDrawn,
  placePatternTooltip,
  readDismissedPatternAlerts,
  writeDismissedPatternAlerts,
} from "@/lib/charts/patternHelp";
import { patternFitScore, type ChartPattern, type PatternKind, type PatternPivot, type PatternStatus } from "@/lib/charts/patterns";

function pivot(index: number, price: number, kind: PatternPivot["kind"], day: number): PatternPivot {
  return { index, price, kind, time: `2024-01-${String(day).padStart(2, "0")}` };
}

function stubPivots(kind: PatternKind): PatternPivot[] {
  if (kind === "cup-handle") {
    return [pivot(10, 100, "high", 10), pivot(40, 78, "low", 20), pivot(70, 99, "high", 28), pivot(82, 94, "low", 5)];
  }
  if (kind === "head-shoulders") {
    return [
      pivot(10, 108, "high", 8),
      pivot(20, 100, "low", 12),
      pivot(30, 116, "high", 16),
      pivot(40, 101, "low", 20),
      pivot(50, 107, "high", 24),
    ];
  }
  if (kind === "inverse-head-shoulders") {
    return [
      pivot(10, 92, "low", 8),
      pivot(20, 100, "high", 12),
      pivot(30, 84, "low", 16),
      pivot(40, 99, "high", 20),
      pivot(50, 93, "low", 24),
    ];
  }
  if (kind === "double-top") {
    return [pivot(10, 110, "high", 8), pivot(22, 100, "low", 14), pivot(34, 109.2, "high", 20)];
  }
  if (kind === "ascending-triangle") {
    return [
      pivot(10, 120, "high", 8),
      pivot(22, 100, "low", 12),
      pivot(34, 120.2, "high", 16),
      pivot(46, 108, "low", 20),
      pivot(58, 119.8, "high", 24),
    ];
  }
  if (kind === "descending-triangle") {
    return [
      pivot(10, 100, "high", 8),
      pivot(22, 80, "low", 12),
      pivot(34, 92, "high", 16),
      pivot(46, 80.2, "low", 20),
      pivot(58, 86, "high", 24),
    ];
  }
  if (kind === "symmetrical-triangle") {
    return [
      pivot(10, 122, "high", 8),
      pivot(22, 96, "low", 12),
      pivot(34, 116, "high", 16),
      pivot(46, 102, "low", 20),
      pivot(58, 112, "high", 24),
    ];
  }
  if (kind === "bull-flag") {
    return [pivot(10, 100, "low", 8), pivot(20, 124, "high", 14), pivot(28, 121, "high", 18), pivot(32, 118, "low", 20)];
  }
  if (kind === "bear-flag") {
    return [pivot(10, 100, "high", 8), pivot(20, 76, "low", 14), pivot(28, 82, "high", 18), pivot(32, 78, "low", 20)];
  }
  if (kind === "flat-base") {
    return [pivot(20, 108, "high", 12), pivot(36, 96.4, "low", 18)];
  }
  return [pivot(10, 90, "low", 8), pivot(22, 100, "high", 14), pivot(34, 90.8, "low", 20)];
}

function stubPattern(kind: PatternKind, status: PatternStatus, extra: Partial<ChartPattern> = {}): ChartPattern {
  const bearish = kind === "head-shoulders" || kind === "double-top" || kind === "descending-triangle" || kind === "bear-flag";
  const breakout = extra.breakout ?? 100;
  const target = extra.target ?? (bearish ? 88 : 112);
  const targetPct = extra.targetPct ?? (bearish ? -12 : 12);
  return {
    id: `${kind}:1:2`,
    kind,
    status,
    score: extra.score ?? 0.85,
    fit: extra.fit ?? { geometry: 0.82, volume: 0.86, recency: 0.91 },
    targetReachedTime: extra.targetReachedTime ?? null,
    invalidatedAfter: extra.invalidatedAfter ?? false,
    invalidatedTime: extra.invalidatedTime ?? null,
    freshSignal: extra.freshSignal ?? false,
    barsSinceTrigger: extra.barsSinceTrigger ?? (status === "triggered" ? 1 : null),
    confidence: "high",
    interval: "1d",
    pivots: extra.pivots ?? stubPivots(kind),
    contour: [],
    neckline: {
      start: { time: "2024-01-01", price: breakout },
      end: { time: "2024-02-01", price: breakout },
      slope: 0,
    },
    breakout,
    invalidation: extra.invalidation ?? (bearish ? 110 : 90),
    target,
    targetPct,
    targetReached: extra.targetReached ?? false,
    volumeNote: extra.volumeNote === undefined ? "Volume dry-up" : extra.volumeNote,
    startIndex: 1,
    endIndex: 40,
    startTime: "2024-01-01",
    endTime: "2024-02-01",
    ...extra,
    kind,
    status,
  };
}

const KINDS: PatternKind[] = [
  "cup-handle",
  "head-shoulders",
  "inverse-head-shoulders",
  "double-top",
  "double-bottom",
  "ascending-triangle",
  "descending-triangle",
  "symmetrical-triangle",
  "bull-flag",
  "bear-flag",
  "flat-base",
];

describe("pattern help copy", () => {
  it("covers every formation kind with bias, forming, and triggered outlooks", () => {
    const titles: Record<PatternKind, string> = {
      "cup-handle": "Cup & Handle · Bullish continuation",
      "head-shoulders": "Head & Shoulders · Bearish reversal",
      "inverse-head-shoulders": "Inverse H&S · Bullish reversal",
      "double-top": "Double Top · Bearish reversal",
      "double-bottom": "Double Bottom · Bullish reversal",
      "ascending-triangle": "Ascending Triangle · Bullish continuation",
      "descending-triangle": "Descending Triangle · Bearish continuation",
      "symmetrical-triangle": "Symmetrical Triangle · Neutral while forming",
      "bull-flag": "Bull Flag · Bullish continuation",
      "bear-flag": "Bear Flag · Bearish continuation",
      "flat-base": "Flat Base · Neutral while forming",
    };
    for (const kind of KINDS) {
      assert.equal(patternHelpTitle(kind), titles[kind]);
      assert.equal(patternBias(kind), titles[kind].split(" · ")[1]);
      const forming = patternHelpCard(stubPattern(kind, "forming"));
      const triggered = patternHelpCard(stubPattern(kind, "triggered"));
      assert.ok(forming.why.length > 40, `${kind} why`);
      assert.ok(forming.expects.length > 40, `${kind} forming expects`);
      assert.ok(triggered.expects.length > 40, `${kind} triggered expects`);
      assert.match(forming.expects, /flips Forming to Triggered/);
      assert.match(forming.expects, /anticipating a Forming setup/);
      assert.match(forming.expects, /retest of it afterward/);
      assert.match(forming.reliability, /Pattern Fit /);
      assert.match(forming.reliability, /shape-fit score/);
      assert.equal(forming.fitNote, PATTERN_FIT_DISCLAIMER);
      assert.notEqual(forming.expects, triggered.expects);
      assert.equal(forming.status, "Forming");
      assert.equal(triggered.status, "Triggered");
    }
  });

  it("uses bullish copy for cup, inverse H&S, and double bottom", () => {
    assert.match(patternWhyDrawn(stubPattern("double-bottom", "forming")), /First low \$90\.00/);
    assert.match(patternExpects(stubPattern("double-bottom", "forming")), /upside move/);
    assert.match(patternExpects(stubPattern("double-bottom", "forming")), /closing above the yellow dashed neckline at \$100\.00/);
    assert.match(patternExpects(stubPattern("double-bottom", "forming")), /flips Forming to Triggered/);
    assert.match(patternExpects(stubPattern("double-bottom", "forming")), /anticipating a Forming setup/);
    assert.match(patternExpects(stubPattern("double-bottom", "forming")), /retest of it afterward/);
    assert.match(patternExpects(stubPattern("inverse-head-shoulders", "forming")), /closing above the yellow dashed neckline/);
    assert.match(patternExpects(stubPattern("cup-handle", "forming")), /closing above the yellow dashed rim/);
    assert.match(patternExpects(stubPattern("double-bottom", "triggered")), /already closed above the neckline/);
    assert.match(patternExpects(stubPattern("cup-handle", "triggered")), /already closed above the rim/);
    assert.doesNotMatch(patternExpects(stubPattern("double-bottom", "triggered")), /flips Forming to Triggered/);
    assert.match(patternExpects(stubPattern("double-bottom", "triggered")), /retest of that neckline afterward/);
  });

  it("uses bearish copy for head and shoulders and double top", () => {
    assert.match(patternWhyDrawn(stubPattern("double-top", "forming")), /First high \$110\.00/);
    assert.match(patternExpects(stubPattern("double-top", "forming")), /downside move/);
    assert.match(patternExpects(stubPattern("double-top", "forming")), /closing below the yellow dashed neckline at \$100\.00/);
    assert.match(patternExpects(stubPattern("double-top", "forming")), /flips Forming to Triggered/);
    assert.match(patternExpects(stubPattern("head-shoulders", "forming")), /closing below the yellow dashed neckline/);
    assert.match(patternExpects(stubPattern("double-top", "triggered")), /already closed below the neckline/);
    assert.match(patternExpects(stubPattern("head-shoulders", "triggered")), /already closed below the neckline/);
  });

  it("formats the three hover sections, key prices, and Pattern Fit from detector fields", () => {
    const card = patternHelpCard(
      stubPattern("double-bottom", "forming", {
        score: 0.85,
        breakout: 42.5,
        invalidation: 38.1,
        target: 46.9,
        targetPct: 10.4,
        pivots: [pivot(10, 38.2, "low", 8), pivot(22, 42.5, "high", 14), pivot(34, 38.4, "low", 20)],
      }),
    );
    assert.equal(card.title, "Double Bottom · Bullish reversal");
    assert.equal(card.status, "Forming");
    assert.equal(card.score, "0.85");
    assert.equal(card.fit, "85/100");
    assert.match(card.why, /First low \$38\.20 on 2024-01-08/);
    assert.match(card.why, /bounce high \$42\.50/);
    assert.match(card.why, /second low \$38\.40/);
    assert.match(card.why, /Volume dried up while the pattern formed/);
    assert.match(card.expects, /measured-move target is \$46\.90 \(\+10\.4%\)/);
    assert.match(card.expects, /setup fails at \$38\.10/);
    assert.match(card.reliability, /Pattern Fit 85\/100/);
    assert.match(card.reliability, /Geometry 82\/100, volume 86\/100, recency 91\/100/);
    assert.equal(card.fitNote, PATTERN_FIT_DISCLAIMER);
    assert.match(card.reliability, /shape-fit score, not a guessed win rate/);
    assert.equal(patternFitScore(0.85), "85/100");
    assert.deepEqual(card.shapeFlags, []);
    assert.ok(card.callouts.some((line) => /Extreme 1/.test(line)));
  });

  it("surfaces shape flags on the hover card", () => {
    const card = patternHelpCard(stubPattern("double-top", "forming", { shapeFlags: ["Volume not confirmed", "Stale: 9 weeks since completion"] }));
    assert.deepEqual(card.shapeFlags, ["Volume not confirmed", "Stale: 9 weeks since completion"]);
  });

  it("marks a reached target and keeps bearish percents negative until then", () => {
    const open = patternHelpCard(stubPattern("double-top", "triggered", { target: 88, targetPct: -12, targetReached: false }));
    assert.equal(open.status, "Triggered");
    assert.match(open.expects, /\$88\.00 \(-12\.0%\)/);
    assert.match(open.expects, /already closed below/);

    const reached = patternHelpCard(
      stubPattern("head-shoulders", "triggered", {
        target: 76.25,
        targetPct: -9.5,
        targetReached: true,
        volumeNote: "Dry-up then breakout volume",
      }),
    );
    assert.match(reached.expects, /\$76\.25 \(already reached\)/);
    assert.match(reached.why, /Volume dried up during the pause, then expanded on the breakout/);
    assert.equal(patternTargetHelpText({ kind: "double-bottom", target: 120, targetPct: 8, targetReached: true }), "$120.00 (already reached)");
  });

  it("omits a stored volume note without inventing one, and never fabricates a win rate", () => {
    const card = patternHelpCard(stubPattern("cup-handle", "forming", { volumeNote: null, fit: undefined }));
    assert.match(card.why, /No volume note was stored/);
    const noted = patternHelpCard(
      stubPattern("cup-handle", "forming", {
        cupHandle: {
          leftRim: { time: "2025-11-03", price: 207.52 },
          cupLow: { time: "2026-06-25", price: 106.37, depthPct: 0.487 },
          rightRim: { time: "2026-10-12", price: 212.94 },
          handleLow: { time: "2026-11-20", price: 142.28, pullbackPct: 0.332 },
          baseDuration: {
            months: 14,
            start: "2025-11-03",
            end: "2026-12-24",
            label: "Base forming: ~14 months · Nov 3, 2025 – Dec 24, 2026",
          },
          notes: [
            "Cup depth 48.7% is stretched versus a textbook 12–35% base.",
            "Handle shakeout 33.2% is stretched; high-beta bases can pull back this far and still recover.",
          ],
        },
      }),
    );
    assert.match(noted.why, /Left rim \$207\.52 on 2025-11-03/);
    assert.match(noted.why, /stretched versus a textbook/);
    assert.match(noted.why, /Base forming: ~14 months/);
    assert.equal(patternVolumePlain(null), null);
    assert.equal(patternVolumePlain("Breakout volume expansion"), "Volume expanded on the breakout, which supports the move.");
    assert.match(patternReliability(stubPattern("cup-handle", "forming", { fit: undefined })), /Pattern Fit 85\/100/);
    assert.doesNotMatch(patternReliability(stubPattern("cup-handle", "forming")), /historical|probability|chance of winning/i);
    assert.match(card.fitNote, /shape-fit score, not a guaranteed win rate/);
  });

  it("shows the volatility scale on Pattern Fit when the detector stamped ATR%", () => {
    const line = patternVolatilityLine({ volatilityScale: 2.5, atrPct: 0.118 });
    assert.equal(line, "Volatility scale 2.5× (11.8% ATR)");
    assert.match(patternReliability(stubPattern("cup-handle", "forming", { volatilityScale: 2.5, atrPct: 0.118 })), /Volatility scale 2.5× \(11.8% ATR\)/);
  });

  it("scopes alerts to one ticker and maps bullish/bearish flash tones", () => {
    assert.equal(patternAlertTone("bullish"), "bullish");
    assert.equal(patternAlertTone("bearish"), "bearish");
    assert.equal(patternAlertTone("neutral"), "neutral");
    const alerts = [
      { symbol: "PLTR", direction: "bullish", target: 40, breakout: 30 },
      { symbol: "TSLA", direction: "bearish", target: 180, breakout: 220 },
    ];
    assert.deepEqual(patternAlertsForSymbol(alerts, "pltr").map((row) => row.symbol), ["PLTR"]);
    assert.deepEqual(patternAlertFlashBySymbol(alerts), { PLTR: "bullish", TSLA: "bearish" });
  });

  it("notes a deep high-beta cup base on the hover card", () => {
    const card = patternHelpCard(
      stubPattern("cup-handle", "forming", {
        breakout: 27,
        pivots: [
          pivot(10, 27, "high", 10),
          pivot(40, 6, "low", 20),
          pivot(70, 26.8, "high", 28),
          pivot(82, 22, "low", 5),
        ],
      }),
    );
    assert.match(card.why, /Deep high-beta base \(78%\)/);
    assert.match(card.why, /overhead supply near the rim/);
  });

  it("notes historical invalidation and target-hit examples on the hover card", () => {
    const broke = patternHelpCard(
      stubPattern("double-bottom", "triggered", { invalidatedAfter: true, invalidatedTime: "2024-03-12", freshSignal: false }),
    );
    assert.equal(broke.badge, "Double Bottom · Broke Inv (Historical)");
    assert.equal(broke.historical, "Historical example: broke invalidation on 2024-03-12.");

    const hit = patternHelpCard(
      stubPattern("cup-handle", "triggered", { targetReached: true, targetReachedTime: "2024-04-02", freshSignal: false }),
    );
    assert.equal(hit.badge, "Cup & Handle · Target Hit (Historical)");
    assert.equal(hit.historical, "Historical example: reached target on 2024-04-02.");
  });

  it("covers v2 hover copy, including the breakout-close confirmation rule", () => {
    const ascending = patternHelpCard(stubPattern("ascending-triangle", "forming"));
    assert.match(ascending.why, /Flat resistance/);
    assert.match(ascending.why, /Rising support/);
    assert.match(ascending.expects, /closing above the yellow dashed breakout line/);
    assert.match(ascending.expects, /flips Forming to Triggered/);
    assert.match(ascending.reliability, /Pattern Fit /);

    const coil = patternHelpCard(stubPattern("symmetrical-triangle", "forming", { direction: "neutral" }));
    assert.match(coil.why, /Falling resistance/);
    assert.match(coil.expects, /no direction yet/);
    assert.match(coil.expects, /flips Forming to Triggered/);

    const flag = patternHelpCard(stubPattern("bull-flag", "forming"));
    assert.match(flag.why, /Flagpole/);
    assert.match(flag.expects, /upside move/);

    const box = patternHelpCard(stubPattern("flat-base", "forming", { direction: "neutral" }));
    assert.match(box.why, /Horizontal box/);
    assert.match(box.expects, /close below/);
  });
});

describe("pattern fresh-signal card", () => {
  it("shows formation, direction, breakout, target, and invalidation for every kind", () => {
    const cup = patternSignalCard(stubPattern("cup-handle", "triggered", { barsSinceTrigger: 4, breakout: 197.01, target: 233.96, targetPct: 18.8, invalidation: 178.21 }));
    assert.equal(cup.kicker, "NEW SIGNAL");
    assert.equal(cup.formation, "Cup & Handle");
    assert.equal(cup.direction, "Bullish continuation");
    assert.equal(cup.breakoutLabel, "Rim / breakout");
    assert.equal(cup.breakout, "$197.01");
    assert.equal(cup.target, "$233.96 (+18.8%)");
    assert.equal(cup.invalidation, "$178.21");
    assert.equal(cup.timing, "Triggered 4 bars ago");

    const hs = patternSignalCard(stubPattern("head-shoulders", "triggered", { barsSinceTrigger: 0 }));
    assert.equal(hs.formation, "Head & Shoulders");
    assert.equal(hs.direction, "Bearish reversal");
    assert.equal(hs.breakoutLabel, "Breakout");
    assert.equal(hs.timing, "Triggered this bar");

    assert.equal(patternSignalCard(stubPattern("inverse-head-shoulders", "triggered")).direction, "Bullish reversal");
    assert.equal(patternSignalCard(stubPattern("double-top", "triggered")).formation, "Double Top");
    assert.equal(patternSignalCard(stubPattern("double-bottom", "triggered")).formation, "Double Bottom");
    assert.equal(patternSignalCard(stubPattern("ascending-triangle", "triggered")).formation, "Ascending Triangle");
    assert.equal(patternSignalCard(stubPattern("bear-flag", "triggered")).direction, "Bearish continuation");
    assert.equal(
      patternSignalCard(stubPattern("flat-base", "triggered", { direction: "bullish" })).direction,
      "Bullish breakout",
    );
  });

  it("remembers dismissed alerts in session storage, keyed by ticker", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    const amt = patternAlertDismissId("amt", "cup-handle:10:80");
    const adbe = patternAlertDismissId("ADBE", "cup-handle:10:80");
    assert.notEqual(amt, adbe);
    writeDismissedPatternAlerts(storage, [amt]);
    assert.deepEqual(readDismissedPatternAlerts(storage), [amt]);
    writeDismissedPatternAlerts(storage, [amt, adbe, amt]);
    assert.deepEqual(readDismissedPatternAlerts(storage), [amt, adbe]);
    assert.deepEqual(readDismissedPatternAlerts({ getItem: () => "not-json" }), []);
  });

  it("notifies listeners when a session alert is dismissed", () => {
    const store = new Map<string, string>();
    const sessionStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    const previous = globalThis.sessionStorage;
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: sessionStorage });
    Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
    try {
      dismissPatternAlert("AMT:cup-handle:10:80");
      assert.equal(dismissedPatternAlertsSnapshot(), "AMT:cup-handle:10:80");
    } finally {
      Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: previous });
    }
  });
});

describe("pattern tooltip placement", () => {
  it("keeps the card inside the chart when the anchor sits near an edge", () => {
    const viewport = { width: 400, height: 240 };
    const popup = { width: 280, height: 180 };
    const bottomRight = placePatternTooltip({ x: 380, y: 220 }, popup, viewport);
    assert.ok(bottomRight.left >= 8);
    assert.ok(bottomRight.top >= 8);
    assert.ok(bottomRight.left + popup.width <= viewport.width - 8);
    assert.ok(bottomRight.top + popup.height <= viewport.height - 8);

    const topLeft = placePatternTooltip({ x: 4, y: 4 }, popup, viewport);
    assert.ok(topLeft.left >= 8);
    assert.ok(topLeft.top >= 8);
    assert.ok(topLeft.left + popup.width <= viewport.width - 8);
    assert.ok(topLeft.top + popup.height <= viewport.height - 8);
  });
});
