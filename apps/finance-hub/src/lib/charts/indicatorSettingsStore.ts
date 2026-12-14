import type Database from "better-sqlite3";

import { sanitizeIndicatorSettings, type IndicatorSettings } from "@/lib/charts/indicatorSettings";

const KEY = "indicators";

export function readChartIndicatorSettings(db: Database.Database): IndicatorSettings | null {
  const row = db.prepare(`SELECT value_json FROM chart_ui_prefs WHERE key = ?`).get(KEY) as { value_json: string } | undefined;
  if (!row) return null;
  try {
    return sanitizeIndicatorSettings(JSON.parse(row.value_json));
  } catch {
    return null;
  }
}

export function writeChartIndicatorSettings(db: Database.Database, settings: IndicatorSettings): void {
  const clean = sanitizeIndicatorSettings(settings);
  db.prepare(
    `INSERT INTO chart_ui_prefs (key, value_json, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`,
  ).run(KEY, JSON.stringify(clean));
}
