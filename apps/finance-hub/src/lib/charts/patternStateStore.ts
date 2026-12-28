import type Database from "better-sqlite3";

import { aggregateCandles } from "@/lib/charts/bars";
import { readStoredCandles } from "@/lib/charts/candleStore";
import {
  atr14PctFromCandles,
  detectChartPatterns,
  parseChartPatterns,
  PATTERN_DETECTOR_VERSION,
  patternIsHistorical,
  patternLabel,
  serializeChartPatterns,
  type ChartPattern,
  type PatternInterval,
} from "@/lib/charts/patterns";
import { loadPhoneSnapshot } from "@/lib/phoneCharts/snapshot";
import type { DataMode } from "@/lib/dataMode";
import type { FlavorId } from "@/lib/flavor";
import { nyYmd } from "@/lib/market/usEquitySession";
import type { ChartCandle } from "@/lib/charts/types";

export type ChartPatternAlert = {
  patternId: string;
  symbol: string;
  interval: PatternInterval;
  kind: string;
  status: string;
  breakout: number;
  target: number;
  targetPct: number;
  invalidation: number;
  score: number;
  firstSeenAt: string;
  lastValidAt: string;
  dismissedDate: string | null;
  confirmedClosedAt: string | null;
  formation: string;
  direction: string;
};

export type PatternScanResult = {
  symbol: string;
  interval: PatternInterval;
  lastBarTime: string;
  patterns: ChartPattern[];
  cached: boolean;
};

type StateRow = {
  last_bar_time: string;
  patterns_json: string;
  detector_version: number | null;
};

type AlertRow = {
  pattern_id: string;
  symbol: string;
  interval: string;
  kind: string;
  status: string;
  breakout: number;
  target: number;
  target_pct: number;
  invalidation: number;
  score: number;
  first_seen_at: string;
  last_valid_at: string;
  dismissed_date: string | null;
  confirmed_closed_at: string | null;
};

const BOOK_INTERVALS: readonly PatternInterval[] = ["1d", "1wk"];

export function ensureChartPatternSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chart_pattern_state (
      symbol TEXT NOT NULL,
      interval TEXT NOT NULL,
      last_bar_time TEXT,
      patterns_json TEXT,
      updated_at TEXT,
      detector_version INTEGER,
      PRIMARY KEY(symbol, interval)
    );
    CREATE TABLE IF NOT EXISTS chart_pattern_alerts (
      pattern_id TEXT PRIMARY KEY,
      symbol TEXT,
      interval TEXT,
      kind TEXT,
      status TEXT,
      breakout REAL,
      target REAL,
      target_pct REAL,
      invalidation REAL,
      score REAL,
      first_seen_at TEXT,
      last_valid_at TEXT,
      dismissed_date TEXT,
      confirmed_closed_at TEXT
    );
  `);
  const columns = db.prepare(`PRAGMA table_info(chart_pattern_state)`).all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "detector_version")) {
    db.exec(`ALTER TABLE chart_pattern_state ADD COLUMN detector_version INTEGER`);
  }
}

function cachedPayloadHasVolatility(patternsJson: string): boolean {
  try {
    const raw = JSON.parse(patternsJson || "[]") as unknown;
    if (!Array.isArray(raw)) return false;
    return raw.every((item) => {
      if (!item || typeof item !== "object") return false;
      const row = item as { volatilityScale?: unknown; atrPct?: unknown };
      return (
        typeof row.volatilityScale === "number" &&
        Number.isFinite(row.volatilityScale) &&
        typeof row.atrPct === "number" &&
        Number.isFinite(row.atrPct)
      );
    });
  } catch {
    return false;
  }
}

export function cachedPatternStateIsCurrent(row: {
  detector_version?: number | null;
  patterns_json: string;
}): boolean {
  if (row.detector_version !== PATTERN_DETECTOR_VERSION) return false;
  return cachedPayloadHasVolatility(row.patterns_json);
}

export function todayEt(now: Date = new Date()): string {
  return nyYmd(now);
}

export function alertPatternId(symbol: string, interval: PatternInterval, patternId: string): string {
  return `${symbol.trim().toUpperCase()}|${interval}|${patternId}`;
}

export function lastBarTimeOf(candles: readonly ChartCandle[]): string | null {
  const last = candles[candles.length - 1];
  if (!last) return null;
  return String(last.time);
}

export function candlesForPatternInterval(
  db: Database.Database,
  symbol: string,
  interval: PatternInterval,
): ChartCandle[] {
  const daily = readStoredCandles(db, symbol, "1d");
  return interval === "1wk" ? aggregateCandles(daily, "1wk") : daily;
}

/** SPY 14-bar ATR% on the same timeframe, when those candles are already stored. */
export function spyMarketAtrPct(db: Database.Database, interval: PatternInterval): number | undefined {
  const spy = candlesForPatternInterval(db, "SPY", interval);
  if (spy.length < 15) return undefined;
  const pct = atr14PctFromCandles(spy);
  return pct > 0 ? pct : undefined;
}

export function listBookPatternSymbols(
  db: Database.Database,
  opts: { flavor?: FlavorId; dataMode?: DataMode; asOf?: string } = {},
): string[] {
  try {
    const snapshot = loadPhoneSnapshot(db, {
      flavor: opts.flavor ?? "main",
      dataMode: opts.dataMode ?? "auto",
      asOf: opts.asOf ?? new Date().toISOString(),
    });
    return snapshot.book.map((row) => row.symbol);
  } catch {
    return [];
  }
}

function readState(db: Database.Database, symbol: string, interval: PatternInterval): StateRow | null {
  const row = db
    .prepare(`SELECT last_bar_time, patterns_json, detector_version FROM chart_pattern_state WHERE symbol = ? AND interval = ?`)
    .get(symbol, interval) as StateRow | undefined;
  return row ?? null;
}

function writeState(
  db: Database.Database,
  symbol: string,
  interval: PatternInterval,
  lastBarTime: string,
  patterns: readonly ChartPattern[],
  updatedAt: string,
): void {
  db.prepare(
    `INSERT INTO chart_pattern_state (symbol, interval, last_bar_time, patterns_json, updated_at, detector_version)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(symbol, interval) DO UPDATE SET
       last_bar_time = excluded.last_bar_time,
       patterns_json = excluded.patterns_json,
       updated_at = excluded.updated_at,
       detector_version = excluded.detector_version`,
  ).run(
    symbol,
    interval,
    lastBarTime,
    JSON.stringify(serializeChartPatterns(patterns)),
    updatedAt,
    PATTERN_DETECTOR_VERSION,
  );
}

function alertIsLive(pattern: ChartPattern): boolean {
  return !patternIsHistorical(pattern);
}

function syncAlerts(
  db: Database.Database,
  symbol: string,
  interval: PatternInterval,
  patterns: readonly ChartPattern[],
  nowIso: string,
): void {
  const liveIds = new Set<string>();
  const upsert = db.prepare(
    `INSERT INTO chart_pattern_alerts (
        pattern_id, symbol, interval, kind, status, breakout, target, target_pct, invalidation, score,
        first_seen_at, last_valid_at, dismissed_date, confirmed_closed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
      ON CONFLICT(pattern_id) DO UPDATE SET
        kind = excluded.kind,
        status = CASE
          WHEN chart_pattern_alerts.confirmed_closed_at IS NOT NULL THEN chart_pattern_alerts.status
          ELSE excluded.status
        END,
        breakout = excluded.breakout,
        target = excluded.target,
        target_pct = excluded.target_pct,
        invalidation = excluded.invalidation,
        score = excluded.score,
        last_valid_at = excluded.last_valid_at`,
  );
  const expire = db.prepare(
    `UPDATE chart_pattern_alerts
     SET status = 'inactive', last_valid_at = ?
     WHERE pattern_id = ? AND confirmed_closed_at IS NULL`,
  );

  for (const pattern of patterns) {
    const id = alertPatternId(symbol, interval, pattern.id);
    if (!alertIsLive(pattern)) {
      expire.run(nowIso, id);
      continue;
    }
    liveIds.add(id);
    upsert.run(
      id,
      symbol,
      interval,
      pattern.kind,
      pattern.status,
      pattern.breakout,
      pattern.target,
      pattern.targetPct,
      pattern.invalidation,
      pattern.score,
      nowIso,
      nowIso,
    );
  }

  const existing = db
    .prepare(`SELECT pattern_id FROM chart_pattern_alerts WHERE symbol = ? AND interval = ? AND status != 'inactive'`)
    .all(symbol, interval) as Array<{ pattern_id: string }>;
  for (const row of existing) {
    if (!liveIds.has(row.pattern_id)) expire.run(nowIso, row.pattern_id);
  }
}

export function scanChartPatterns(
  db: Database.Database,
  symbol: string,
  interval: PatternInterval,
  candles: readonly ChartCandle[],
  opts: {
    now?: Date;
    detect?: (bars: readonly ChartCandle[], interval: PatternInterval) => ChartPattern[];
  } = {},
): PatternScanResult {
  ensureChartPatternSchema(db);
  const ticker = symbol.trim().toUpperCase();
  const lastBarTime = lastBarTimeOf(candles) ?? "";
  const cached = readState(db, ticker, interval);
  if (cached && cached.last_bar_time === lastBarTime && lastBarTime && cachedPatternStateIsCurrent(cached)) {
    return {
      symbol: ticker,
      interval,
      lastBarTime,
      patterns: parseChartPatterns(JSON.parse(cached.patterns_json || "[]") as unknown),
      cached: true,
    };
  }
  const detect =
    opts.detect ??
    ((bars: readonly ChartCandle[], iv: PatternInterval) =>
      detectChartPatterns(bars, iv, {
        marketAtrPct: spyMarketAtrPct(db, iv),
        dailyCandles: iv === "1wk" ? readStoredCandles(db, ticker, "1d") : undefined,
      }));
  const patterns = detect(candles, interval);
  const nowIso = (opts.now ?? new Date()).toISOString();
  writeState(db, ticker, interval, lastBarTime, patterns, nowIso);
  syncAlerts(db, ticker, interval, patterns, nowIso);
  return { symbol: ticker, interval, lastBarTime, patterns, cached: false };
}

export function scanBookChartPatterns(
  db: Database.Database,
  opts: {
    flavor?: FlavorId;
    dataMode?: DataMode;
    symbols?: readonly string[];
    now?: Date;
    detect?: (bars: readonly ChartCandle[], interval: PatternInterval) => ChartPattern[];
    loadCandles?: (symbol: string, interval: PatternInterval) => ChartCandle[];
  } = {},
): PatternScanResult[] {
  ensureChartPatternSchema(db);
  const symbols = opts.symbols ?? listBookPatternSymbols(db, opts);
  const load = opts.loadCandles ?? ((symbol, interval) => candlesForPatternInterval(db, symbol, interval));
  const out: PatternScanResult[] = [];
  for (const symbol of symbols) {
    for (const interval of BOOK_INTERVALS) {
      const candles = load(symbol, interval);
      if (candles.length === 0) continue;
      out.push(scanChartPatterns(db, symbol, interval, candles, { now: opts.now, detect: opts.detect }));
    }
  }
  return out;
}

function rowToAlert(row: AlertRow): ChartPatternAlert {
  const interval: PatternInterval = row.interval === "1wk" ? "1wk" : "1d";
  const kind = row.kind;
  return {
    patternId: row.pattern_id,
    symbol: row.symbol,
    interval,
    kind,
    status: row.status,
    breakout: row.breakout,
    target: row.target,
    targetPct: row.target_pct,
    invalidation: row.invalidation,
    score: row.score,
    firstSeenAt: row.first_seen_at,
    lastValidAt: row.last_valid_at,
    dismissedDate: row.dismissed_date,
    confirmedClosedAt: row.confirmed_closed_at,
    formation: patternLabel(kind as ChartPattern["kind"]) || kind,
    direction: row.target < row.breakout ? "bearish" : "bullish",
  };
}

export function listValidBookPatternAlerts(
  db: Database.Database,
  opts: { today?: string; symbols?: readonly string[] } = {},
): ChartPatternAlert[] {
  ensureChartPatternSchema(db);
  const today = opts.today ?? todayEt();
  const rows = db
    .prepare(
      `SELECT pattern_id, symbol, interval, kind, status, breakout, target, target_pct, invalidation, score,
              first_seen_at, last_valid_at, dismissed_date, confirmed_closed_at
       FROM chart_pattern_alerts
       WHERE confirmed_closed_at IS NULL
         AND status != 'inactive'
         AND (dismissed_date IS NULL OR dismissed_date != ?)
       ORDER BY score DESC, last_valid_at DESC`,
    )
    .all(today) as AlertRow[];
  const book = opts.symbols ? new Set(opts.symbols.map((symbol) => symbol.toUpperCase())) : null;
  return rows.filter((row) => (book ? book.has(row.symbol.toUpperCase()) : true)).map(rowToAlert);
}

export function applyPatternAlertAction(
  db: Database.Database,
  patternId: string,
  action: "dismiss-today" | "confirm-close",
  opts: { today?: string; nowIso?: string } = {},
): ChartPatternAlert | null {
  ensureChartPatternSchema(db);
  const id = patternId.trim();
  if (!id) return null;
  const existing = db.prepare(`SELECT pattern_id FROM chart_pattern_alerts WHERE pattern_id = ?`).get(id) as
    | { pattern_id: string }
    | undefined;
  if (!existing) return null;
  if (action === "dismiss-today") {
    db.prepare(`UPDATE chart_pattern_alerts SET dismissed_date = ? WHERE pattern_id = ?`).run(opts.today ?? todayEt(), id);
  } else {
    db.prepare(`UPDATE chart_pattern_alerts SET confirmed_closed_at = ?, status = 'closed' WHERE pattern_id = ?`).run(
      opts.nowIso ?? new Date().toISOString(),
      id,
    );
  }
  const row = db
    .prepare(
      `SELECT pattern_id, symbol, interval, kind, status, breakout, target, target_pct, invalidation, score,
              first_seen_at, last_valid_at, dismissed_date, confirmed_closed_at
       FROM chart_pattern_alerts WHERE pattern_id = ?`,
    )
    .get(id) as AlertRow | undefined;
  return row ? rowToAlert(row) : null;
}

export function toPhonePatternAlerts(alerts: readonly ChartPatternAlert[]): Array<{
  patternId: string;
  symbol: string;
  interval: PatternInterval;
  kind: string;
  formation: string;
  status: string;
  direction: string;
  breakout: number;
  target: number;
  targetPct: number;
  invalidation: number;
}> {
  return alerts.map((alert) => ({
    patternId: alert.patternId,
    symbol: alert.symbol,
    interval: alert.interval,
    kind: alert.kind,
    formation: alert.formation,
    status: alert.status,
    direction: alert.direction,
    breakout: alert.breakout,
    target: alert.target,
    targetPct: alert.targetPct,
    invalidation: alert.invalidation,
  }));
}
