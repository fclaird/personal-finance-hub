import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_ORIGIN,
  WINDOW_BUNDLE_ID,
  WINDOW_PROCESS_NAME,
  assertPlistSafeOrigin,
  bundleIdToQuit,
  freshWindowState,
  iconCandidates,
  installDestination,
  isLegacyChromeOpener,
  isWindowExecutable,
  mainFrameAction,
  maySignalProcessName,
  newWindowAction,
  normalizeOrigin,
  pidsToQuit,
  relaunchPlan,
} from "./bridgeWindow.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const origin = DEFAULT_ORIGIN;

describe("normalizeOrigin", () => {
  it("keeps the loopback https origin and drops a path", () => {
    assert.equal(normalizeOrigin("https://127.0.0.1:3000/api/health"), origin);
    assert.equal(assertPlistSafeOrigin("https://127.0.0.1:3000/"), origin);
  });

  it("rejects schemes that are not http(s)", () => {
    assert.throws(() => normalizeOrigin("javascript:alert(1)"), /http or https/);
  });
});

describe("new window and main frame", () => {
  it("loads the hub in the same window, including a relative link", () => {
    assert.equal(newWindowAction("https://127.0.0.1:3000/positions", origin), "load");
    assert.equal(newWindowAction("/positions", origin), "load");
    assert.equal(newWindowAction("http://127.0.0.1:3000/positions", origin), "load");
    assert.equal(newWindowAction("https://localhost:3000/", origin), "load");
    assert.equal(mainFrameAction("https://127.0.0.1:3000/", origin), "allow");
  });

  it("sends target=_blank off the hub to the default browser", () => {
    assert.equal(newWindowAction("https://finance.yahoo.com/quote/AAPL", origin), "external");
    assert.equal(newWindowAction("mailto:chris@example.com", origin), "external");
  });

  it("keeps a Schwab redirect inside the existing window", () => {
    assert.equal(mainFrameAction("https://client.schwab.com/Login", origin), "allow");
    assert.equal(mainFrameAction("https://127.0.0.1:3000/api/schwab/callback?code=1", origin), "allow");
  });

  it("does not navigate the window to about:blank or javascript", () => {
    assert.equal(newWindowAction("about:blank", origin), "ignore");
    assert.equal(newWindowAction("javascript:void(0)", origin), "ignore");
    assert.equal(mainFrameAction("javascript:void(0)", origin), "ignore");
  });

  it("sends a different loopback port out and keeps blob content in the window", () => {
    assert.equal(newWindowAction("https://127.0.0.1:3049/", origin), "external");
    assert.equal(newWindowAction("blob:https://127.0.0.1:3000/uuid", origin), "load");
    assert.equal(mainFrameAction("mailto:chris@example.com", origin), "external");
  });
});

describe("fresh window state", () => {
  it("is one dark fullscreen window with tabs disallowed", () => {
    assert.deepEqual(freshWindowState(origin), {
      url: `${origin}/`,
      fullscreen: true,
      tabbingMode: "disallowed",
      appearance: "dark",
      background: "#0a0a0a",
      bundleId: WINDOW_BUNDLE_ID,
    });
  });
});

describe("which process may be quit", () => {
  it("quits only another Financial Bridge window", () => {
    const processes = [
      { pid: 10, bundleId: WINDOW_BUNDLE_ID, executable: "/Applications/Financial Bridge.app/Contents/MacOS/FinancialBridge" },
      { pid: 11, executable: "/usr/local/bin/node" },
      { pid: 12, bundleId: "com.google.Chrome", executable: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
      { pid: 13, bundleId: "com.apple.Safari", executable: "/Applications/Safari.app/Contents/MacOS/Safari" },
      { pid: 14, executable: "/bin/zsh" },
      { pid: 15, executable: "/sbin/launchd" },
      { pid: 16, executable: "/Applications/Financial Bridge.app/Contents/MacOS/FinancialBridge" },
      { pid: 0, bundleId: WINDOW_BUNDLE_ID },
    ];
    assert.deepEqual(pidsToQuit(processes, 16), [10]);
  });

  it("never selects Chrome, Safari, or the launchd label", () => {
    assert.equal(bundleIdToQuit("com.google.Chrome"), null);
    assert.equal(bundleIdToQuit("com.apple.Safari"), null);
    assert.equal(bundleIdToQuit("com.chris.financialbridge"), null);
    assert.equal(bundleIdToQuit('com.evil"; say hi'), null);
    assert.equal(bundleIdToQuit(WINDOW_BUNDLE_ID), WINDOW_BUNDLE_ID);
    assert.equal(maySignalProcessName(WINDOW_PROCESS_NAME), true);
    assert.equal(maySignalProcessName("node"), false);
    assert.equal(maySignalProcessName("Google Chrome"), false);
    assert.equal(isLegacyChromeOpener('tell application "Google Chrome"\n'), true);
    assert.equal(isLegacyChromeOpener("#!/bin/zsh\nexec /usr/bin/open -a \"$APP\"\n"), false);
    assert.equal(
      isWindowExecutable("/Applications/Financial Bridge.app/Contents/MacOS/FinancialBridge"),
      true,
    );
    assert.equal(isWindowExecutable("/usr/local/bin/node"), false);
  });
});

describe("install path and relaunch", () => {
  it("replaces /Applications/Financial Bridge.app when that app is already there", () => {
    assert.equal(
      installDestination({ canWriteApplications: false, home: "/Users/chris", systemAppExists: true }),
      "/Applications/Financial Bridge.app",
    );
    assert.equal(
      installDestination({ canWriteApplications: false, home: "/Users/chris", systemAppExists: false }),
      "/Users/chris/Applications/Financial Bridge.app",
    );
  });

  it("looks for the existing icon before a repo copy", () => {
    const paths = iconCandidates({
      destination: "/Applications/Financial Bridge.app",
      home: "/Users/chris",
      repoRoot: "/Users/chris/Projects/personal-finance-hub/apps/finance-hub",
    });
    assert.equal(
      paths[0],
      "/Applications/Financial Bridge.app/Contents/Resources/FinancialBridge-AppIcon.icns",
    );
    assert.equal(paths.at(-1)?.endsWith("scripts/bridge-window/FinancialBridge-AppIcon.icns"), true);
  });

  it("relaunches with open -n of this bundle only", () => {
    const plan = relaunchPlan(4321, "/Applications/Financial Bridge.app");
    assert.deepEqual(plan.openArgv, ["/usr/bin/open", "-n", "--", "/Applications/Financial Bridge.app"]);
    assert.equal(plan.waitPid, 4321);
    assert.throws(() => relaunchPlan(0, "/Applications/Financial Bridge.app"));
    assert.throws(() => relaunchPlan(4, "/usr/local/bin/node"));
  });
});

describe("launcher sources", () => {
  const install = fs.readFileSync(path.join(dir, "install-financial-bridge.sh"), "utf8");
  const opener = fs.readFileSync(path.join(dir, "open-bridge-window.sh"), "utf8");
  const swift = fs.readFileSync(path.join(dir, "bridge-window/main.swift"), "utf8");
  const plist = fs.readFileSync(path.join(dir, "bridge-window/Info.plist.template"), "utf8");
  const sources = [install, opener, swift]
    .map((text) => text
      .split("\n")
      .filter((line) => {
        const trimmed = line.trim();
        return !trimmed.startsWith("#") && !trimmed.startsWith("//");
      })
      .join("\n"))
    .join("\n");

  it("does not name Chrome, killall, pkill, or launchctl", () => {
    assert.doesNotMatch(sources, /killall|pkill|launchctl|Google Chrome|com\.google\.Chrome/);
    assert.match(install, /pgrep -x FinancialBridge/);
    assert.match(opener, /\/usr\/bin\/open -a/);
    assert.doesNotMatch(opener, /osascript/);
  });

  it("shares one bundle id and a fullscreen window with no tabbing", () => {
    assert.match(swift, /com\.chris\.financialbridge\.window/);
    assert.match(plist, /com\.chris\.financialbridge\.window/);
    assert.match(plist, /__BRIDGE_ORIGIN__/);
    assert.match(swift, /tabbingMode = \.disallowed/);
    assert.match(swift, /toggleFullScreen/);
    assert.match(swift, /\/usr\/bin\/open -n --/);
    assert.match(swift, /return nil/);
  });
});

describe("bridgeWindow CLI", () => {
  const script = path.join(dir, "bridgeWindow.mjs");

  function run(args) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }

  it("prints the install destination and a plist-safe origin", () => {
    assert.equal(run(["normalize-origin", "https://127.0.0.1:3000/api/health"]), origin);
    assert.equal(
      run(["destination", "--can-write", "0", "--home", "/Users/chris", "--system-app", "1"]),
      "/Applications/Financial Bridge.app",
    );
    assert.equal(run(["bundle-id-to-quit", "com.google.Chrome"]), "");
    assert.equal(run(["bundle-id-to-quit", WINDOW_BUNDLE_ID]), WINDOW_BUNDLE_ID);
  });
});
