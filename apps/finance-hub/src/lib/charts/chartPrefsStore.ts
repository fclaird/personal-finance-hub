import type Database from "better-sqlite3";

import { migrateChartPrefs, type ChartPrefs } from "@/lib/charts/chartPrefs";

const KEY = "prefs";

/** The Charts prefs blob, mirrored so the phone push can read the MA ribbon and Ichimoku. */
export function readStoredChartPrefs(db: Database.Database): ChartPrefs | null {
  const table = db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'chart_ui_prefs'`).get();
  if (!table) return null;
  const row = db.prepare(`SELECT value_json FROM chart_ui_prefs WHERE key = ?`).get(KEY) as { value_json: string } | undefined;
  if (!row) return null;
  try {
    return migrateChartPrefs(JSON.parse(row.value_json));
  } catch {
    return null;
  }
}

export function writeStoredChartPrefs(db: Database.Database, prefs: ChartPrefs): void {
  const clean = migrateChartPrefs(prefs);
  db.prepare(
    `INSERT INTO chart_ui_prefs (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`,
  ).run(KEY, JSON.stringify(clean));
}
