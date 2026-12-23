"use client";

import Link from "next/link";

import { formatMaybeInt, formatMaybeUsdCompact } from "@/lib/companyOverview/format";
import { companyPageHref } from "@/lib/companyOverview/symbolRail";
import type { ValuationCheckPayload, ValuationSourceSnapshot } from "@/lib/companyOverview/valuationCheck";

function sourceName(id: ValuationSourceSnapshot["id"]): string {
  if (id === "yahoo") return "Yahoo";
  if (id === "fmp") return "FMP";
  return "SEC";
}

function statusLabel(source: ValuationSourceSnapshot): string {
  if (source.status === "ok") return "checked";
  if (source.status === "missing") return "no figures";
  return "unavailable";
}

function pctLabel(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

function signedUsd(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const compact = formatMaybeUsdCompact(Math.abs(value));
  if (value > 0) return `+${compact}`;
  if (value < 0) return `-${compact}`;
  return compact;
}

function confidenceLabel(confidence: ValuationCheckPayload["recommendation"]["confidence"]): string {
  if (confidence === "high") return "High confidence";
  if (confidence === "reconciled") return "Reconciled";
  if (confidence === "medium") return "2-source match";
  return "Unconfirmed";
}

export function ValuationCheckBanner({
  check,
  symbol,
}: {
  check: ValuationCheckPayload | null | undefined;
  symbol?: string;
}) {
  if (!check?.hasWarning) return null;
  const yahoo = check.sourcesChecked.find((row) => row.id === "yahoo");
  const fmp = check.sourcesChecked.find((row) => row.id === "fmp");
  const sec = check.sourcesChecked.find((row) => row.id === "sec");
  const netDebtSource = check.capitalStructure.netDebtSource;
  const recommendation = check.recommendation;
  const liveEv = check.liveEnterpriseValue;
  const filingsHref = symbol ? companyPageHref(symbol, "filings") : null;

  return (
    <div
      role="alert"
      className="w-full rounded-xl border-2 border-amber-300 bg-amber-950 p-5 text-amber-50 shadow-[0_0_0_1px_rgba(251,191,36,0.35)]"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-amber-200 bg-amber-400 text-xl font-black text-zinc-950"
        >
          !
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xl font-bold tracking-tight text-amber-50 sm:text-2xl">
            {check.headline ?? "Valuation / Share-Count Mismatch Detected"}
            {symbol ? <span className="ml-2 font-mono text-lg text-amber-100">{symbol}</span> : null}
          </div>
          <p className="mt-2 text-sm leading-6 text-amber-50">
            {check.explanation ??
              "Market Cap, Enterprise Value, or share count do not agree across sources. Do not treat Key Stats as a single-class equity value."}
          </p>
        </div>
      </div>

      {recommendation ? (
        <div className="mt-4 rounded-xl border-2 border-emerald-300 bg-zinc-950 p-4 text-zinc-50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-emerald-200">Recommended Valuation Basis</div>
            <span className="rounded-full border border-emerald-300 bg-emerald-950 px-2 py-0.5 text-[11px] font-semibold text-emerald-100">
              {confidenceLabel(recommendation.confidence)}
            </span>
          </div>
          <p className="mt-2 text-lg font-bold leading-7 text-zinc-50">{recommendation.solutionHeadline}</p>
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-zinc-400 bg-zinc-900 px-3 py-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-300">Most Likely Market Cap</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-50">
                {formatMaybeUsdCompact(recommendation.recommendedMarketCap)}
              </dd>
              <p className="mt-1 text-xs leading-5 text-zinc-300">{recommendation.marketCapBasis}</p>
            </div>
            <div className="rounded-lg border border-zinc-400 bg-zinc-900 px-3 py-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-zinc-300">Most Likely Enterprise Value</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-50">
                {formatMaybeUsdCompact(recommendation.recommendedEnterpriseValue)}
              </dd>
              <p className="mt-1 text-xs leading-5 text-zinc-300">{recommendation.enterpriseValueBasis}</p>
            </div>
          </dl>
          <p className="mt-3 text-sm leading-6 text-zinc-100">{recommendation.guidance}</p>
          {recommendation.confidence === "low" && filingsHref ? (
            <p className="mt-2 text-sm">
              <Link href={filingsHref} className="font-semibold text-emerald-200 underline decoration-emerald-300 underline-offset-2">
                Open Filings
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}

      <dl className="mt-4 grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-amber-300/70 bg-zinc-950/70 px-3 py-2">
          <dt className="text-xs font-semibold uppercase tracking-wide text-amber-200">Yahoo Market Cap</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-amber-50">{formatMaybeUsdCompact(yahoo?.marketCap)}</dd>
        </div>
        <div className="rounded-lg border border-amber-300/70 bg-zinc-950/70 px-3 py-2">
          <dt className="text-xs font-semibold uppercase tracking-wide text-amber-200">FMP Market Cap</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-amber-50">{formatMaybeUsdCompact(fmp?.marketCap)}</dd>
        </div>
        <div className="rounded-lg border border-amber-300/70 bg-zinc-950/70 px-3 py-2">
          <dt className="text-xs font-semibold uppercase tracking-wide text-amber-200">Yahoo Enterprise Value</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-amber-50">
            {formatMaybeUsdCompact(yahoo?.enterpriseValue)}
          </dd>
        </div>
        <div className="rounded-lg border border-amber-300/70 bg-zinc-950/70 px-3 py-2">
          <dt className="text-xs font-semibold uppercase tracking-wide text-amber-200">Live FMP Market Cap + SEC net debt</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-amber-50">
            {formatMaybeUsdCompact(liveEv?.fmpSecLiveEv)}
          </dd>
        </div>
        <div className="rounded-lg border border-amber-300/70 bg-zinc-950/70 px-3 py-2">
          <dt className="text-xs font-semibold uppercase tracking-wide text-amber-200">FMP annual Enterprise Value</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-amber-50">
            {formatMaybeUsdCompact(liveEv?.fmpAnnualEv ?? fmp?.enterpriseValue)}
          </dd>
        </div>
        <div className="rounded-lg border border-amber-300/70 bg-zinc-950/70 px-3 py-2">
          <dt className="text-xs font-semibold uppercase tracking-wide text-amber-200">Implied EV − Market Cap</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-amber-50">
            {signedUsd(check.capitalStructure.impliedEvMinusMarketCap)}
          </dd>
        </div>
        <div className="rounded-lg border border-amber-300/70 bg-zinc-950/70 px-3 py-2">
          <dt className="text-xs font-semibold uppercase tracking-wide text-amber-200">
            {netDebtSource === "sec" ? "SEC Net Debt" : netDebtSource === "fmp" ? "FMP Net Debt" : "Net Debt"}
          </dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-amber-50">
            {formatMaybeUsdCompact(check.capitalStructure.netDebt)}
          </dd>
        </div>
      </dl>

      <ul className="mt-4 space-y-1 text-sm text-amber-50">
        <li>
          Yahoo vs FMP Market Cap divergence: <span className="font-semibold tabular-nums">{pctLabel(check.marketCap.divergencePct)}</span>
          {check.marketCap.flagged ? " — flagged" : check.marketCap.comparable ? " — within 10%" : " — not comparable"}
        </li>
        <li>
          Yahoo EV vs live FMP/SEC EV divergence:{" "}
          <span className="font-semibold tabular-nums">{pctLabel(check.enterpriseValue.divergencePct)}</span>
          {check.enterpriseValue.flagged ? " — flagged" : check.enterpriseValue.comparable ? " — within 10%" : " — not comparable"}
        </li>
        <li>
          Yahoo vs FMP shares outstanding: {formatMaybeInt(yahoo?.sharesOutstanding)} vs {formatMaybeInt(fmp?.sharesOutstanding)}{" "}
          <span className="font-semibold tabular-nums">({pctLabel(check.sharesOutstanding.divergencePct)})</span>
          {check.sharesOutstanding.flagged ? " — flagged" : ""}
        </li>
        <li>
          Capital-structure gap vs net debt: {signedUsd(check.capitalStructure.gap)}{" "}
          <span className="font-semibold tabular-nums">({pctLabel(check.capitalStructure.gapPctOfMax)} of max(Market Cap, EV))</span>
          {check.capitalStructure.flagged ? " — flagged" : check.capitalStructure.comparable ? " — reconciled" : " — not comparable"}
        </li>
        {sec?.noncontrollingInterest != null ? (
          <li>SEC noncontrolling / redeemable interest: {formatMaybeUsdCompact(sec.noncontrollingInterest)}</li>
        ) : null}
        {sec?.sharesOutstanding != null ? <li>SEC shares outstanding: {formatMaybeInt(sec.sharesOutstanding)}</li> : null}
        {liveEv?.fmpAnnualEv != null && yahoo?.enterpriseValue != null ? (
          <li>
            FMP annual EV vs Yahoo live EV (context only): {formatMaybeUsdCompact(liveEv.fmpAnnualEv)} vs{" "}
            {formatMaybeUsdCompact(yahoo.enterpriseValue)}
          </li>
        ) : null}
      </ul>

      <p className="mt-3 text-xs leading-5 text-amber-100">
        Sources checked:{" "}
        {check.sourcesChecked
          .map((source) => `${sourceName(source.id)} (${statusLabel(source)}${source.detail ? `: ${source.detail}` : ""})`)
          .join(" · ")}
        {check.sourcesDiverged.length > 0 ? ` Diverged: ${check.sourcesDiverged.join("; ")}.` : ""}
        {check.sourcesMatched.length > 0 ? ` Matched: ${check.sourcesMatched.join("; ")}.` : ""}
      </p>
    </div>
  );
}

export function ValuationVerifiedBadge({ check }: { check: ValuationCheckPayload | null | undefined }) {
  if (!check || check.hasWarning) return null;
  if (check.verified) {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-400 bg-emerald-950 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
        2 sources verified
      </span>
    );
  }
  const checked = check.sourcesChecked.filter((row) => row.status === "ok").map((row) => sourceName(row.id));
  if (checked.length === 0) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
      Sources checked: {checked.join(", ")}
    </span>
  );
}

export function CompareValuationWarning({
  rows,
}: {
  rows: Array<{ symbol: string; check: ValuationCheckPayload | null | undefined }>;
}) {
  const flagged = rows.filter((row) => row.check?.hasWarning);
  if (flagged.length === 0) return null;
  const names = flagged.map((row) => row.symbol).join(", ");
  return (
    <div className="grid gap-3">
      <p className="text-sm font-semibold text-amber-100">
        {names} {flagged.length === 1 ? "has" : "have"} Market Cap, Enterprise Value, or share-count figures that do
        not agree across sources. Use the recommended valuation basis on each banner before comparing multiples.
      </p>
      {flagged.map((row) => (
        <ValuationCheckBanner key={row.symbol} check={row.check} symbol={row.symbol} />
      ))}
    </div>
  );
}
