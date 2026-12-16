import fs from "node:fs";
import path from "node:path";

import { capDiagnosticText } from "@/lib/diagnosticText";
import { ensureDirSync } from "@/lib/fs";
import { getAppDataDir } from "@/lib/paths";

/** Rotate app.log once it grows past this size. One backup: app.log.1. */
export const APP_LOG_MAX_BYTES = 8 * 1024 * 1024;

/** One append cannot carry a Schwab HTML/JSON body. */
export const APP_LOG_LINE_MAX_CHARS = 400;

function explicitLogPath(): string | null {
  const override = process.env.FINANCE_HUB_APP_LOG;
  if (!override || override === "0" || override === "1" || override === "off") return null;
  return override;
}

function runningUnderTestRunner(): boolean {
  if (process.env.FINANCE_HUB_APP_LOG === "0" || process.env.FINANCE_HUB_APP_LOG === "off") return true;
  const args = [...process.execArgv, ...process.argv];
  return args.some((arg) => arg === "--test" || arg.startsWith("--test="));
}

/**
 * Real app log, a path from FINANCE_HUB_APP_LOG, or null when this process is a test.
 * `npm test` used to append glance_cache_warm failures to ~/.local/share/finance-hub/logs/app.log.
 */
export function resolveAppLogPath(): string | null {
  const explicit = explicitLogPath();
  if (explicit) return explicit;
  if (runningUnderTestRunner()) return null;
  return path.join(getAppDataDir(), "logs", "app.log");
}

export function errorToLogText(err: unknown): string {
  if (err instanceof Error) {
    const stack = err.stack ? `\n${err.stack}` : "";
    return `${err.name}: ${err.message}${stack}`;
  }
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function rotateLogFileIfNeeded(logPath: string, maxBytes: number) {
  let size = 0;
  try {
    size = fs.statSync(logPath).size;
  } catch {
    return;
  }
  if (size <= maxBytes) return;
  const backup = `${logPath}.1`;
  try {
    fs.rmSync(backup, { force: true });
    fs.renameSync(logPath, backup);
  } catch {
    // Best-effort. A later append is still length-capped.
  }
}

export function appendAppLog(logPath: string, message: string, maxBytes = APP_LOG_MAX_BYTES) {
  const dir = path.dirname(logPath);
  ensureDirSync(dir);
  rotateLogFileIfNeeded(logPath, maxBytes);
  const line = `[${new Date().toISOString()}] ${capDiagnosticText(message, APP_LOG_LINE_MAX_CHARS)}\n`;
  fs.appendFileSync(logPath, line, "utf-8");
}

export function logLine(message: string) {
  const logPath = resolveAppLogPath();
  if (!logPath) return;
  try {
    appendAppLog(logPath, message);
  } catch {
    // Best-effort logging only.
  }
}

export function logError(context: string, err: unknown) {
  logLine(`${context}: ${errorToLogText(err)}`);
}
