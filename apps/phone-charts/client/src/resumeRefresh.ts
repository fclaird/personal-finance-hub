/** How long to wait before another foreground data refresh. */
export const FOREGROUND_REFRESH_MS = 15_000;

export const RELOAD_GUARD_KEY = "fh.phone.reload.v1";

/** Pull the hashed main script URL out of an index.html document. */
export function mainAssetFromHtml(html: string): string | null {
  const match = html.match(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/i);
  const src = match?.[1]?.trim();
  return src ? assetPath(src) : null;
}

export function assetPath(src: string, base = "https://phone-charts.pages.dev/"): string | null {
  try {
    return new URL(src, base).pathname;
  } catch {
    return src.startsWith("/") ? src : null;
  }
}

export function loadedMainAsset(doc: Document): string | null {
  const scripts = [...doc.querySelectorAll("script[src]")] as HTMLScriptElement[];
  const script = scripts.find((item) => item.type === "module") ?? scripts[0];
  if (!script) return null;
  return assetPath(script.getAttribute("src") || script.src, doc.baseURI);
}

/** True when the live shell points at a different main script than this page loaded. */
export function buildReloadNeeded(loaded: string | null, live: string | null): boolean {
  if (!loaded || !live) return false;
  return loaded !== live;
}

/**
 * Reload only once per live fingerprint.
 * A stale shell that survives reload must not loop.
 */
export function shouldReloadForBuild(input: {
  loaded: string | null;
  live: string | null;
  guardedFingerprint: string | null;
}): boolean {
  if (!buildReloadNeeded(input.loaded, input.live)) return false;
  return input.guardedFingerprint !== input.live;
}

export function foregroundRefreshDue(lastAt: number, now: number, cooldownMs = FOREGROUND_REFRESH_MS): boolean {
  if (!(lastAt > 0) || !Number.isFinite(lastAt)) return true;
  if (!Number.isFinite(now)) return false;
  return now - lastAt >= cooldownMs;
}

export function phoneShellNeedsNoStore(pathname: string): boolean {
  return pathname === "/" || pathname === "/index.html" || pathname === "/sw.js";
}
