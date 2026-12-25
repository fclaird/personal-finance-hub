import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FOREGROUND_REFRESH_MS,
  buildReloadNeeded,
  foregroundRefreshDue,
  mainAssetFromHtml,
  phoneShellNeedsNoStore,
  shouldReloadForBuild,
} from "./resumeRefresh";

describe("phone resume refresh", () => {
  it("reads the hashed main script from index.html and ignores a matching fingerprint", () => {
    const html = `<!doctype html><script type="module" crossorigin src="/assets/index-abc123.js"></script>`;
    assert.equal(mainAssetFromHtml(html), "/assets/index-abc123.js");
    assert.equal(buildReloadNeeded("/assets/index-abc123.js", "/assets/index-abc123.js"), false);
    assert.equal(buildReloadNeeded("/assets/index-abc123.js", "/assets/index-def456.js"), true);
    assert.equal(buildReloadNeeded(null, "/assets/index-def456.js"), false);
  });

  it("reloads once for a new fingerprint and refuses a second reload of the same shell", () => {
    assert.equal(
      shouldReloadForBuild({
        loaded: "/assets/index-old.js",
        live: "/assets/index-new.js",
        guardedFingerprint: null,
      }),
      true,
    );
    assert.equal(
      shouldReloadForBuild({
        loaded: "/assets/index-old.js",
        live: "/assets/index-new.js",
        guardedFingerprint: "/assets/index-new.js",
      }),
      false,
    );
  });

  it("allows the first foreground refresh and then waits out the 15 second cooldown", () => {
    const start = 1_000_000;
    assert.equal(foregroundRefreshDue(0, start), true);
    assert.equal(foregroundRefreshDue(start, start + FOREGROUND_REFRESH_MS - 1), false);
    assert.equal(foregroundRefreshDue(start, start + FOREGROUND_REFRESH_MS), true);
  });

  it("marks the HTML shell and service worker as no-store", () => {
    assert.equal(phoneShellNeedsNoStore("/"), true);
    assert.equal(phoneShellNeedsNoStore("/index.html"), true);
    assert.equal(phoneShellNeedsNoStore("/sw.js"), true);
    assert.equal(phoneShellNeedsNoStore("/assets/index-abc.js"), false);
    assert.equal(phoneShellNeedsNoStore("/api/snapshot"), false);
  });
});
