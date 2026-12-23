"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";

import { formatMaybeInt, formatMaybeUsdCompact } from "@/lib/companyOverview/format";
import { companyPageHref } from "@/lib/companyOverview/symbolRail";
import type { ValuationCheckPayload, ValuationSourceSnapshot } from "@/lib/companyOverview/valuationCheck";

const BAR_SHELL = "w-full overflow-hidden rounded-lg border border-amber-500/25 bg-zinc-900/70";
const TOGGLE_BTN =
  "flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 text-left hover:bg-zinc-800/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-amber-400/70 sm:flex-nowrap";
const RECEIPT_CARD = "rounded-md border border-zinc-400 bg-zinc-950 px-2.5 py-1.5";
const RECEIPT_LABEL = "text-[11px] font-medium uppercase tracking-wide text-zinc-300";
const RECEIPT_VALUE = "mt-0.5 text-sm font-semibold tabular-nums text-zinc-50";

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

function solutionHeadline(check: ValuationCheckPayload): string {
  return (
    check.recommendation?.solutionHeadline ??
    check.headline ??
    "Market Cap or Enterprise Value figures disagree across sources"
  );
}

function Receipt({ label, value }: { label: string; value: string }) {
  return (
    <div className={RECEIPT_CARD}>
      <dt className={RECEIPT_LABEL}>{label}</dt>
      <dd className={RECEIPT_VALUE}>{value}</dd>
    </div>
  );
}

function ValuationCheckDetails({
  check,
  symbol,
}: {
  check: ValuationCheckPayload;
  symbol?: string;
}) {
  const yahoo = check.sourcesChecked.find((row) => row.id === "yahoo");
  const fmp = check.sourcesChecked.find((row) => row.id === "fmp");
  const sec = check.sourcesChecked.find((row) => row.id === "sec");
  const netDebtSource = check.capitalStructure.netDebtSource;
  const recommendation = check.recommendation;
  const liveEv = check.liveEnterpriseValue;
  const filingsHref = symbol ? companyPageHref(symbol, "filings") : null;

  return (
    <div className="grid gap-3">
      {check.explanation ? <p className="text-sm leading-6 text-zinc-300">{check.explanation}</p> : null}

      {recommendation ? (
        <div className="rounded-lg border border-zinc-400 bg-zinc-950 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-zinc-300">Recommended Valuation Basis</div>
            <span className="rounded-full border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
              {confidenceLabel(recommendation.confidence)}
            </span>
          </div>
          <p className="mt-2 text-sm font-semibold leading-6 text-zinc-50">{recommendation.solutionHeadline}</p>
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className={RECEIPT_CARD}>
              <dt className={RECEIPT_LABEL}>Most Likely Market Cap</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-zinc-50">
                {formatMaybeUsdCompact(recommendation.recommendedMarketCap)}
              </dd>
              <p className="mt-1 text-xs leading-5 text-zinc-300">{recommendation.marketCapBasis}</p>
            </div>
            <div className={RECEIPT_CARD}>
              <dt className={RECEIPT_LABEL}>Most Likely Enterprise Value</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-zinc-50">
                {formatMaybeUsdCompact(recommendation.recommendedEnterpriseValue)}
              </dd>
              <p className="mt-1 text-xs leading-5 text-zinc-300">{recommendation.enterpriseValueBasis}</p>
            </div>
          </dl>
          <p className="mt-3 text-sm leading-6 text-zinc-200">{recommendation.guidance}</p>
          {recommendation.confidence === "low" && filingsHref ? (
            <p className="mt-2 text-sm">
              <Link href={filingsHref} className="font-semibold text-cyan-300 underline decoration-cyan-400/70 underline-offset-2">
                Open Filings
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}

      <dl className="grid gap-2 sm:grid-cols-2">
        <Receipt label="Yahoo Market Cap" value={formatMaybeUsdCompact(yahoo?.marketCap)} />
        <Receipt label="FMP Market Cap" value={formatMaybeUsdCompact(fmp?.marketCap)} />
        <Receipt label="Yahoo Enterprise Value" value={formatMaybeUsdCompact(yahoo?.enterpriseValue)} />
        <Receipt label="Live FMP Market Cap + SEC net debt" value={formatMaybeUsdCompact(liveEv?.fmpSecLiveEv)} />
        <Receipt
          label="FMP annual Enterprise Value"
          value={formatMaybeUsdCompact(liveEv?.fmpAnnualEv ?? fmp?.enterpriseValue)}
        />
        <Receipt label="Implied EV − Market Cap" value={signedUsd(check.capitalStructure.impliedEvMinusMarketCap)} />
        <Receipt
          label={netDebtSource === "sec" ? "SEC Net Debt" : netDebtSource === "fmp" ? "FMP Net Debt" : "Net Debt"}
          value={formatMaybeUsdCompact(check.capitalStructure.netDebt)}
        />
      </dl>

      <ul className="space-y-1 text-sm text-zinc-300">
        <li>
          Yahoo vs FMP Market Cap divergence: <span className="font-semibold tabular-nums text-zinc-100">{pctLabel(check.marketCap.divergencePct)}</span>
          {check.marketCap.flagged ? " — flagged" : check.marketCap.comparable ? " — within 10%" : " — not comparable"}
        </li>
        <li>
          Yahoo EV vs live FMP/SEC EV divergence:{" "}
          <span className="font-semibold tabular-nums text-zinc-100">{pctLabel(check.enterpriseValue.divergencePct)}</span>
          {check.enterpriseValue.flagged ? " — flagged" : check.enterpriseValue.comparable ? " — within 10%" : " — not comparable"}
        </li>
        <li>
          Yahoo vs FMP shares outstanding: {formatMaybeInt(yahoo?.sharesOutstanding)} vs {formatMaybeInt(fmp?.sharesOutstanding)}{" "}
          <span className="font-semibold tabular-nums text-zinc-100">({pctLabel(check.sharesOutstanding.divergencePct)})</span>
          {check.sharesOutstanding.flagged ? " — flagged" : ""}
        </li>
        <li>
          Capital-structure gap vs net debt: {signedUsd(check.capitalStructure.gap)}{" "}
          <span className="font-semibold tabular-nums text-zinc-100">
            ({pctLabel(check.capitalStructure.gapPctOfMax)} of max(Market Cap, EV))
          </span>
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

      <p className="text-xs leading-5 text-zinc-300">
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

function CollapsibleMismatchBar({
  summary,
  children,
}: {
  summary: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className={BAR_SHELL}>
      <button
        type="button"
        className={TOGGLE_BTN}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400/80" />
        <span className="shrink-0 text-xs font-medium text-amber-200/90">Valuation mismatch</span>
        <span className="order-3 min-w-0 w-full text-sm leading-5 text-zinc-200 sm:order-none sm:w-auto sm:flex-1 sm:truncate">
          {summary}
        </span>
        <span className="ml-auto shrink-0 rounded-md border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-xs font-medium text-zinc-200">
          {open ? "Hide ▴" : "Details ▾"}
        </span>
      </button>
      <div
        id={panelId}
        inert={!open}
        aria-hidden={!open}
        className={"grid transition-[grid-template-rows] duration-200 ease-out " + (open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}
      >
        <div className="overflow-hidden">
          <div className="border-t border-amber-500/20 px-3 py-3">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function ValuationCheckBanner({
  check,
  symbol,
}: {
  check: ValuationCheckPayload | null | undefined;
  symbol?: string;
}) {
  if (!check?.hasWarning) return null;

  return (
    <CollapsibleMismatchBar summary={solutionHeadline(check)}>
      <ValuationCheckDetails check={check} symbol={symbol} />
    </CollapsibleMismatchBar>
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
  const flagged = rows.filter((row): row is { symbol: string; check: ValuationCheckPayload } => Boolean(row.check?.hasWarning));
  if (flagged.length === 0) return null;
  const names = flagged.map((row) => row.symbol).join(", ");
  const top = flagged[0]!;
  const summary = `${names} — ${solutionHeadline(top.check)}`;

  return (
    <CollapsibleMismatchBar summary={summary}>
      <div className="grid gap-4">
        {flagged.map((row) => (
          <section key={row.symbol} className="grid gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-sm font-semibold text-zinc-50">{row.symbol}</span>
              <span className="text-sm text-zinc-300">{solutionHeadline(row.check)}</span>
            </div>
            <ValuationCheckDetails check={row.check} symbol={row.symbol} />
          </section>
        ))}
      </div>
    </CollapsibleMismatchBar>
  );
}
