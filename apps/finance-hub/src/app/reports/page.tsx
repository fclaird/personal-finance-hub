"use client";

import { PAGE_FRAME } from "@/app/components/pageFrame";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { EditablePageHeading } from "@/app/components/EditableHeading";
import { usePrivacy } from "@/app/components/PrivacyProvider";
import {
  MonthlyRealizedTradesSection,
  WeeklyRealizedTradesSection,
  YtdRealizedTradesSection,
  type ReportTrade,
} from "@/app/reports/realizedSections";
import { tradeCountLabel, winLossLabel } from "@/lib/analytics/reportActivityRows";
import {
  PERIOD_KINDS,
  type PeriodKind,
} from "@/lib/analytics/periodWindows";
import { formatUsd2 } from "@/lib/format";
import { formatDisplayDate } from "@/lib/formatDate";
import { posNegClass } from "@/lib/terminal/colors";

type ReportMetrics = {
  netBalance: number | null;
  plDollars: number | null;
  plPct: number | null;
  plTitle?: string;
  realizedDollars: number | null;
  realizedTaxableDollars?: number | null;
  realizedShelteredDollars?: number | null;
  realizedShortTermDollars?: number | null;
  realizedLongTermDollars?: number | null;
  washSaleCount?: number;
  unrealizedTaxableLosses?: number | null;
  vsSpy: number | null;
  vsQqq: number | null;
};

type ReportPayload = {
  ok: boolean;
  period?: PeriodKind;
  metrics?: ReportMetrics;
  trades?: ReportTrade[];
  footnotes?: string[];
  error?: string;
};

const PERIOD_LABELS: Record<PeriodKind, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly (last 5 weeks)",
  ytd: "YTD",
};

function formatPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const sign = v >= 0 ? "+" : "";
  return `${sign}${v.toFixed(2)}%`;
}

function usd2Masked(v: number | null | undefined, masked: boolean): string {
  return formatUsd2(v, { mask: masked });
}

function MetricCard({
  title,
  value,
  sub,
  className,
}: {
  title: string;
  value: string;
  sub?: string | null;
  className?: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-300 bg-white p-4 shadow-sm dark:border-white/25 dark:bg-zinc-900/60">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        {title}
      </div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums tracking-tight ${className ?? ""}`}>
        {value}
      </div>
      {sub ? <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{sub}</div> : null}
    </div>
  );
}

function RealizedTradesSection({
  title,
  trades,
  masked,
  secondary = false,
}: {
  title: string;
  trades: ReportTrade[];
  masked: boolean;
  secondary?: boolean;
}) {
  return (
    <section>
      <h2
        className={`mb-3 text-sm font-semibold uppercase tracking-wide ${
          secondary ? "text-zinc-500 dark:text-zinc-400" : "text-zinc-600 dark:text-zinc-300"
        }`}
      >
        {title}
      </h2>
      {trades.length === 0 ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          No closing trades with realized P&amp;L in this window.{" "}
          <Link href="/connections" className="text-teal-700 underline dark:text-teal-300">
            Sync TRADE history
          </Link>{" "}
          on Connections if you expect activity.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-300 dark:border-white/25">
          <table className="min-w-full border-collapse text-left text-sm">
            <thead className="border-b border-zinc-400 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:border-white/40 dark:bg-zinc-900/80 dark:text-zinc-400">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Account</th>
                <th className="px-3 py-2">Symbol</th>
                <th className="px-3 py-2">Description</th>
                <th className="px-3 py-2 text-right">Realized</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id} className="border-t border-zinc-200 dark:border-white/20">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                    {formatDisplayDate(t.tradeDate, { fallback: t.tradeDate })}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-zinc-600 dark:text-zinc-300">
                    {t.accountLabel}
                  </td>
                  <td className="px-3 py-2 font-medium">{t.symbol ?? "—"}</td>
                  <td className="max-w-md truncate px-3 py-2 text-zinc-600 dark:text-zinc-300">
                    {t.description ?? "—"}
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${
                      t.realizedDollars != null ? posNegClass(t.realizedDollars) : ""
                    }`}
                  >
                    {t.realizedDollars != null ? usd2Masked(t.realizedDollars, masked) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}


function ReportsPageInner() {
  const privacy = usePrivacy();
  const router = useRouter();
  const searchParams = useSearchParams();
  const periodParam = searchParams.get("period");
  const taxYearParam = searchParams.get("taxYear");
  const taxYear = taxYearParam && /^\d{4}$/.test(taxYearParam) ? taxYearParam : null;
  const period: PeriodKind = taxYear
    ? "ytd"
    : PERIOD_KINDS.includes(periodParam as PeriodKind)
      ? (periodParam as PeriodKind)
      : "daily";

  const [data, setData] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const qs = new URLSearchParams({ period });
        if (taxYear) qs.set("taxYear", taxYear);
        const resp = await fetch(`/api/reports?${qs.toString()}`, { cache: "no-store" });
        const json = (await resp.json()) as ReportPayload;
        if (!cancelled) {
          if (json.ok) setData(json);
          else setError(json.error ?? "Failed to load report");
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period, taxYear]);

  const metrics = data?.metrics;
  const trades = data?.trades ?? [];
  const footnotes = data?.footnotes ?? [];

  const plPct = metrics?.plPct;
  const plSub = useMemo(() => {
    if (plPct == null) return null;
    return formatPct(plPct);
  }, [plPct]);

  function setPeriod(next: PeriodKind) {
    router.replace(`/reports?period=${next}`);
  }

  function setTaxYear(year: string) {
    router.replace(`/reports?period=ytd&taxYear=${encodeURIComponent(year)}`);
  }

  const currentYear = new Date().getFullYear();
  const taxYears = [currentYear - 1, currentYear];

  return (
    <div className={PAGE_FRAME}>
      <EditablePageHeading pageId="reports" defaultTitle="Realized gain/loss" />

      <div className="flex flex-wrap items-center gap-2">
        {PERIOD_KINDS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPeriod(p)}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              period === p && !taxYear
                ? "bg-teal-700 text-white dark:bg-teal-600"
                : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            }`}
          >
            {PERIOD_LABELS[p]}
          </button>
        ))}
        <label className="ml-2 text-sm text-zinc-600 dark:text-zinc-300">
          Tax year
          <select
            className="ml-2 rounded-lg border border-zinc-400 bg-white px-2 py-1.5 text-sm text-zinc-900 dark:border-zinc-400 dark:bg-zinc-950 dark:text-zinc-100"
            style={{ colorScheme: "dark" }}
            value={taxYear ?? ""}
            onChange={(event) => {
              if (event.target.value) setTaxYear(event.target.value);
              else setPeriod("ytd");
            }}
          >
            <option value="">Current window</option>
            {taxYears.map((year) => (
              <option key={year} value={String(year)}>
                {year}
              </option>
            ))}
          </select>
        </label>
        <a
          href={`/api/reports?period=${encodeURIComponent(period)}${taxYear ? `&taxYear=${taxYear}` : ""}&format=csv`}
          className="rounded-lg border border-zinc-400 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 dark:border-zinc-400 dark:bg-zinc-950 dark:text-zinc-100"
        >
          Export realized CSV
        </a>
        <Link
          href="/reports/continuity"
          className="rounded-lg border border-zinc-400 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 dark:border-zinc-400 dark:bg-zinc-950 dark:text-zinc-100"
        >
          Family continuity snapshot
        </Link>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {loading && !data ? (
        <div className="text-sm text-zinc-500 dark:text-zinc-400">Loading report…</div>
      ) : null}

      {metrics ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <MetricCard
              title="Net portfolio balance"
              value={usd2Masked(metrics.netBalance, privacy.masked)}
            />
            <MetricCard
              title={metrics.plTitle ?? "Period P&L"}
              value={usd2Masked(metrics.plDollars, privacy.masked)}
              sub={plSub}
              className={posNegClass(metrics.plDollars ?? 0)}
            />
            <MetricCard
              title="Taxable realized"
              value={usd2Masked(metrics.realizedTaxableDollars ?? metrics.realizedDollars, privacy.masked)}
              className={posNegClass(metrics.realizedTaxableDollars ?? metrics.realizedDollars ?? 0)}
            />
            <MetricCard
              title="Tax-sheltered realized"
              value={usd2Masked(metrics.realizedShelteredDollars ?? null, privacy.masked)}
              className={posNegClass(metrics.realizedShelteredDollars ?? 0)}
            />
            <MetricCard
              title="vs SPY"
              value={formatPct(metrics.vsSpy)}
              className={posNegClass(metrics.vsSpy ?? 0)}
            />
            <MetricCard
              title="vs QQQ"
              value={formatPct(metrics.vsQqq)}
              className={posNegClass(metrics.vsQqq ?? 0)}
            />
          </div>

          {period === "ytd" ? (
            <div className="rounded-xl border border-zinc-400 bg-white p-4 dark:border-zinc-400 dark:bg-zinc-900/60">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-200">
                YTD tax-loss harvesting & estimated tax
              </h2>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-300">Taxable short-term</dt>
                  <dd className={`font-semibold tabular-nums ${posNegClass(metrics.realizedShortTermDollars ?? 0)}`}>
                    {usd2Masked(metrics.realizedShortTermDollars ?? null, privacy.masked)}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-300">Taxable long-term</dt>
                  <dd className={`font-semibold tabular-nums ${posNegClass(metrics.realizedLongTermDollars ?? 0)}`}>
                    {usd2Masked(metrics.realizedLongTermDollars ?? null, privacy.masked)}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-300">Unrealized taxable losses</dt>
                  <dd className={`font-semibold tabular-nums ${posNegClass(metrics.unrealizedTaxableLosses ?? 0)}`}>
                    {usd2Masked(metrics.unrealizedTaxableLosses ?? null, privacy.masked)}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-300">Wash-sale flags</dt>
                  <dd className="font-semibold tabular-nums">{metrics.washSaleCount ?? 0}</dd>
                </div>
              </dl>
              <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-300">
                Taxable realized {usd2Masked(metrics.realizedTaxableDollars ?? metrics.realizedDollars, privacy.masked)}
                {" · "}
                Tax-sheltered {usd2Masked(metrics.realizedShelteredDollars ?? null, privacy.masked)}
                {trades.length > 0 ? (
                  <span className="text-zinc-500 dark:text-zinc-300">
                    {" "}
                    · {tradeCountLabel(trades.length)} · {winLossLabel(trades)}
                  </span>
                ) : null}
              </p>
            </div>
          ) : null}

          {footnotes.length > 0 ? (
            <ul className="list-inside list-disc space-y-1 text-xs text-zinc-500 dark:text-zinc-400">
              {footnotes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          ) : null}

          {period === "daily" ? (
            <RealizedTradesSection title="Realized trades" trades={trades} masked={privacy.masked} />
          ) : null}

          {period === "weekly" ? (
            <WeeklyRealizedTradesSection trades={trades} masked={privacy.masked} />
          ) : null}

          {period === "monthly" ? (
            <MonthlyRealizedTradesSection trades={trades} masked={privacy.masked} />
          ) : null}

          {period === "ytd" ? (
            <YtdRealizedTradesSection trades={trades} masked={privacy.masked} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<div className="px-4 py-6 text-sm text-zinc-500">Loading…</div>}>
      <ReportsPageInner />
    </Suspense>
  );
}
