"use client";

import { useCallback, useEffect, useState } from "react";

import { COMPANY_CARD, COMPANY_LABEL } from "@/app/components/company/companyUi";
import { formatDisplayDate } from "@/lib/formatDate";
import type { NewsItem } from "@/lib/news/types";

function formatNewsTime(pubDate: string): string {
  const t = Date.parse(pubDate);
  if (!Number.isFinite(t)) return "—";
  const d = new Date(t);
  if ((Date.now() - t) / 3_600_000 < 24) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return formatDisplayDate(d.toISOString().slice(0, 10), { short: true });
}

export function CompanyNewsGrid({
  symbol,
  companyName,
  maxItems = 18,
}: {
  symbol: string;
  companyName: string | null;
  maxItems?: number;
}) {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set("mode", "company");
      qs.set("symbols", symbol);
      if (companyName?.trim()) qs.set("companyName", companyName.trim());
      const resp = await fetch(`/api/terminal/news?${qs}`, { cache: "no-store" });
      const json = (await resp.json()) as { ok: boolean; items?: NewsItem[]; error?: string };
      if (!json.ok) throw new Error(json.error ?? "Failed to load news");
      setItems((json.items ?? []).slice(0, maxItems));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [symbol, companyName, maxItems]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  return (
    <div className={COMPANY_CARD}>
      <div className="text-sm font-semibold text-zinc-50">News</div>
      <p className={COMPANY_LABEL}>Headlines matched to this ticker.</p>
      {error ? <p className="mt-2 text-sm text-red-300">{error}</p> : null}
      {loading && items.length === 0 ? <p className="mt-3 text-sm text-zinc-300">Loading news…</p> : null}
      {!loading && items.length === 0 ? <p className="mt-3 text-sm text-zinc-300">No headlines yet.</p> : null}
      {items.length > 0 ? (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {items.map((item) => {
            const external = item.link.startsWith("http://") || item.link.startsWith("https://");
            return (
              <li key={`${item.link}|${item.title}`} className="rounded-lg border border-zinc-500 bg-zinc-900 p-3">
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-300">
                  <span>{item.source}</span>
                  <span aria-hidden>·</span>
                  <span className="tabular-nums normal-case">{formatNewsTime(item.pubDate)}</span>
                </div>
                {external ? (
                  <a
                    href={item.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block text-sm font-medium leading-snug text-cyan-300 hover:underline"
                  >
                    {item.title}
                  </a>
                ) : (
                  <div className="mt-1 text-sm font-medium leading-snug text-zinc-100">{item.title}</div>
                )}
                {item.body && item.body !== item.title ? (
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-zinc-300">{item.body}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
