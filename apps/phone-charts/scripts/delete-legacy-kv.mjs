#!/usr/bin/env node
/**
 * Delete leftover per-push KV keys from before the single `bundle` value.
 * Prefixes: c: (candles), snap: (snapshots), and the old manifest key.
 *
 * The free tier allows 1,000 writes, deletes, and lists per day. This script
 * lists one page and deletes at most --budget keys (default 400) so the day's
 * live pushes still fit. Run it again on a later day until it prints "none left".
 *
 * From apps/phone-charts, using the namespace id already in wrangler.toml:
 *
 *   node scripts/delete-legacy-kv.mjs --namespace-id <PHONE id>
 *   node scripts/delete-legacy-kv.mjs --namespace-id <PHONE id> --budget 400
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
function flag(name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  return args[index + 1];
}

const namespaceId = flag("--namespace-id", "");
const budget = Number(flag("--budget", "400"));
if (!namespaceId || !Number.isFinite(budget) || budget < 1) {
  console.error("Usage: node scripts/delete-legacy-kv.mjs --namespace-id <id> [--budget 400]");
  process.exit(1);
}

function wrangler(wranglerArgs) {
  return execFileSync("npx", ["wrangler", ...wranglerArgs, "--remote"], {
    encoding: "utf8",
    cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), ".."),
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function listedNames(text) {
  const start = text.indexOf("[");
  const parsed = JSON.parse(start >= 0 ? text.slice(start) : text);
  const rows = Array.isArray(parsed) ? parsed : parsed.result ?? parsed.keys ?? [];
  return rows.map((row) => (typeof row === "string" ? row : row.name)).filter(Boolean);
}

const prefixes = ["c:", "snap:", "manifest"];
const keys = [];
for (const prefix of prefixes) {
  if (keys.length >= budget) break;
  const text = wrangler(["kv", "key", "list", `--namespace-id=${namespaceId}`, `--prefix=${prefix}`]);
  for (const name of listedNames(text)) {
    if (name === "bundle" || name === "sync-request" || name.startsWith("yahoo:")) continue;
    keys.push(name);
    if (keys.length >= budget) break;
  }
}

if (keys.length === 0) {
  console.log("none left");
  process.exit(0);
}

const file = path.join(os.tmpdir(), `phone-charts-legacy-keys-${Date.now()}.json`);
fs.writeFileSync(file, JSON.stringify(keys));
wrangler(["kv", "bulk", "delete", file, `--namespace-id=${namespaceId}`, "--force"]);
fs.rmSync(file, { force: true });
console.log(`deleted ${keys.length} legacy keys (budget ${budget}). Run again tomorrow if more remain.`);
