"use client";

import { useCallback, useEffect, useState } from "react";

import { COMPANY_CARD, COMPANY_LABEL } from "@/app/components/company/companyUi";
import { formatDisplayDateTime } from "@/lib/formatDate";
import type { XSymbolPayload } from "@/lib/x/types";

export function XSymbolDigestCard({ symbol }: { symbol: string }) {
  const [payload, setPayload] = useState<(XSymbolPayload & { hasData?: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const resp = await fetch(`/api/terminal/x-symbol?symbol=${encodeURIComponent(symbol)}`, { cache: "no-store" });
      const json = (await resp.json()) as XSymbolPayload & { ok?: boolean; hasData?: boolean; error?: string };
      if (json.ok === false) throw new Error(json.error ?? "Could not load X digest");
      setPayload(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPayload(null);
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    setError(null);
    try {
      const resp = await fetch("/api/terminal/x-symbol/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol }),
      });
      const json = (await resp.json()) as XSymbolPayload & { ok?: boolean; error?: string };
      if (!json.ok) throw new Error(json.error ?? "Refresh failed");
      setPayload({ ...json, hasData: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className={COMPANY_CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-zinc-50">X Symbol Digest</div>
          <p className={COMPANY_LABEL}>Cached posts for this ticker. Refresh pulls a new digest.</p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={refreshing}
          className="h-8 rounded-md border border-zinc-400 bg-zinc-900 px-3 text-xs font-semibold text-zinc-100 hover:bg-zinc-800 disabled:opacity-40"
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {error ? <p className="mt-2 text-sm text-red-300">{error}</p> : null}
      {loading ? <p className="mt-3 text-sm text-zinc-300">Loading digest…</p> : null}
      {!loading && payload?.summary ? (
        <p className="mt-3 text-sm leading-6 text-zinc-200">{payload.summary}</p>
      ) : null}
      {!loading && !payload?.summary ? (
        <p className="mt-3 text-sm text-zinc-300">No X digest cached for {symbol} yet.</p>
      ) : null}
      {payload?.generatedAt ? (
        <p className="mt-2 text-xs text-zinc-300">Generated {formatDisplayDateTime(payload.generatedAt)}</p>
      ) : null}
      {payload?.posts?.length ? (
        <ul className="mt-3 space-y-2">
          {payload.posts.slice(0, 6).map((post) => (
            <li key={post.id} className="rounded-lg border border-zinc-500 bg-zinc-900 px-3 py-2">
              <a
                href={post.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-cyan-300 hover:underline"
              >
                {post.author}
              </a>
              <p className="mt-1 text-xs leading-5 text-zinc-300">{post.text}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
