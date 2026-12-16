/**
 * Decisions for the single Financial Bridge window.
 * The Mac app in scripts/bridge-window/main.swift follows the same rules.
 * This module never starts a server, never signals a process, and never reads .env.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const WINDOW_BUNDLE_ID = "com.chris.financialbridge.window";
export const WINDOW_PROCESS_NAME = "FinancialBridge";
export const WINDOW_EXECUTABLE_SUFFIX = "/Financial Bridge.app/Contents/MacOS/FinancialBridge";
export const DEFAULT_ORIGIN = "https://127.0.0.1:3000";

/** launchd label and everyday browsers. Quitting these is never the window. */
export const BLOCKED_QUIT_BUNDLE_IDS = new Set([
  "com.chris.financialbridge",
  "com.google.Chrome",
  "com.google.Chrome.canary",
  "com.apple.Safari",
]);

function posixPath(value) {
  return String(value).split("\\").join("/");
}

export function normalizeOrigin(input) {
  const raw = String(input ?? "").trim() || DEFAULT_ORIGIN;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Not an origin URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Origin must be http or https: ${raw}`);
  }
  if (!url.hostname) throw new Error(`Origin is missing a host: ${raw}`);
  return url.origin;
}

export function assertPlistSafeOrigin(input) {
  const origin = normalizeOrigin(input);
  if (/[&<>"']/.test(origin)) {
    throw new Error("Origin is not safe to write into Info.plist");
  }
  return origin;
}

function parsed(urlString, origin) {
  try {
    return new URL(urlString, `${origin}/`);
  } catch {
    return null;
  }
}

function isLoopbackHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

/**
 * What a new window / target=_blank / cmd-click should do.
 * @returns {"load" | "external" | "ignore"}
 */
export function newWindowAction(urlString, originInput) {
  const origin = normalizeOrigin(originInput);
  const url = parsed(urlString, origin);
  if (!url) return "ignore";
  const protocol = url.protocol;
  if (protocol === "javascript:" || protocol === "about:") return "ignore";
  if (protocol === "blob:" || protocol === "data:") return "load";
  if (protocol !== "http:" && protocol !== "https:") return "external";
  if (url.origin === origin) return "load";
  const originUrl = new URL(origin);
  if (isLoopbackHost(url.hostname) && isLoopbackHost(originUrl.hostname) && url.port === originUrl.port) {
    return "load";
  }
  return "external";
}

/**
 * What a navigation in the existing window should do.
 * http(s) stays in this window, including a Schwab OAuth redirect.
 * @returns {"allow" | "external" | "ignore"}
 */
export function mainFrameAction(urlString, originInput) {
  const origin = normalizeOrigin(originInput);
  const action = newWindowAction(urlString, origin);
  if (action === "ignore") return "ignore";
  if (action === "load") return "allow";
  const url = parsed(urlString, origin);
  if (url && (url.protocol === "http:" || url.protocol === "https:")) return "allow";
  return "external";
}

export function freshWindowState(originInput) {
  const origin = assertPlistSafeOrigin(originInput);
  return {
    url: `${origin}/`,
    fullscreen: true,
    tabbingMode: "disallowed",
    appearance: "dark",
    background: "#0a0a0a",
    bundleId: WINDOW_BUNDLE_ID,
  };
}

export function bundleIdToQuit(bundleId) {
  if (typeof bundleId !== "string") return null;
  const id = bundleId.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(id)) return null;
  if (BLOCKED_QUIT_BUNDLE_IDS.has(id)) return null;
  return id;
}

export function installDestination({ canWriteApplications, home, systemAppExists }) {
  if (systemAppExists || canWriteApplications) return "/Applications/Financial Bridge.app";
  if (typeof home !== "string" || home.length === 0) {
    throw new Error("home is required when /Applications is not writable");
  }
  return `${posixPath(home).replace(/\/+$/, "")}/Applications/Financial Bridge.app`;
}

export function iconCandidates({ destination, home, repoRoot }) {
  const apps = [
    destination,
    "/Applications/Financial Bridge.app",
    home ? `${posixPath(home).replace(/\/+$/, "")}/Applications/Financial Bridge.app` : null,
  ].filter(Boolean);
  const paths = [];
  for (const app of apps) {
    paths.push(`${String(app).replace(/\/+$/, "")}/Contents/Resources/FinancialBridge-AppIcon.icns`);
  }
  if (repoRoot) {
    const root = posixPath(repoRoot).replace(/\/+$/, "");
    paths.push(`${root}/assets/FinancialBridge-AppIcon.icns`);
    paths.push(`${root}/scripts/bridge-window/FinancialBridge-AppIcon.icns`);
  }
  return [...new Set(paths)];
}

export function bundleResourceDirs({ destination, home }) {
  const apps = [
    destination,
    "/Applications/Financial Bridge.app",
    home ? `${posixPath(home).replace(/\/+$/, "")}/Applications/Financial Bridge.app` : null,
  ].filter(Boolean);
  return [...new Set(apps.map((app) => `${String(app).replace(/\/+$/, "")}/Contents/Resources`))];
}

export function isWindowExecutable(executable) {
  if (typeof executable !== "string" || executable.length === 0) return false;
  return posixPath(executable).endsWith(WINDOW_EXECUTABLE_SUFFIX);
}

export function maySignalProcessName(name) {
  return name === WINDOW_PROCESS_NAME;
}

/**
 * Pids of other Financial Bridge window processes.
 * Chrome, node, zsh, and launchd do not match: they have neither this bundle id
 * nor this executable path.
 */
export function pidsToQuit(processes, selfPid) {
  const self = Number(selfPid);
  const pids = [];
  for (const proc of processes ?? []) {
    const pid = Number(proc?.pid);
    if (!Number.isInteger(pid) || pid <= 0 || pid === self) continue;
    if (proc.bundleId === WINDOW_BUNDLE_ID || isWindowExecutable(proc.executable)) pids.push(pid);
  }
  return pids;
}

export function isLegacyChromeOpener(text) {
  return typeof text === "string" && text.includes('tell application "Google Chrome"');
}

export function relaunchPlan(pid, bundlePath) {
  const id = Number(pid);
  if (!Number.isInteger(id) || id <= 0) throw new Error("pid must be a positive integer");
  if (typeof bundlePath !== "string" || !bundlePath.endsWith(".app")) {
    throw new Error("bundlePath must be the Financial Bridge.app bundle");
  }
  if (/[\0\n\r]/.test(bundlePath)) throw new Error("bundlePath has a newline");
  return {
    pid: id,
    bundlePath,
    waitPid: id,
    openArgv: ["/usr/bin/open", "-n", "--", bundlePath],
  };
}

function argValue(argv, flag) {
  const index = argv.indexOf(flag);
  if (index < 0 || index + 1 >= argv.length) return "";
  return argv[index + 1];
}

function printCli(argv) {
  const [command, ...rest] = argv;
  if (command === "normalize-origin") {
    process.stdout.write(`${assertPlistSafeOrigin(rest[0] || DEFAULT_ORIGIN)}\n`);
    return;
  }
  if (command === "destination") {
    process.stdout.write(
      `${installDestination({
        canWriteApplications: argValue(rest, "--can-write") === "1",
        home: argValue(rest, "--home"),
        systemAppExists: argValue(rest, "--system-app") === "1",
      })}\n`,
    );
    return;
  }
  if (command === "icon-paths") {
    const paths = iconCandidates({
      destination: argValue(rest, "--destination"),
      home: argValue(rest, "--home"),
      repoRoot: argValue(rest, "--repo"),
    });
    process.stdout.write(`${paths.join("\n")}\n`);
    return;
  }
  if (command === "resource-dirs") {
    const dirs = bundleResourceDirs({
      destination: argValue(rest, "--destination"),
      home: argValue(rest, "--home"),
    });
    process.stdout.write(`${dirs.join("\n")}\n`);
    return;
  }
  if (command === "bundle-id-to-quit") {
    const id = bundleIdToQuit(rest[0] || "");
    process.stdout.write(`${id ?? ""}\n`);
    return;
  }
  if (command === "legacy-chrome-opener") {
    const text = fs.readFileSync(rest[0], "utf8");
    process.exit(isLegacyChromeOpener(text) ? 0 : 2);
  }
  throw new Error(`Unknown command: ${command || "(none)"}`);
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (invokedDirectly()) {
  try {
    printCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
