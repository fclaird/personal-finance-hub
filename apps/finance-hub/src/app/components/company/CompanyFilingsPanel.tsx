"use client";

import { useMemo, useState } from "react";

import { COMPANY_CARD, COMPANY_INPUT, COMPANY_LABEL } from "@/app/components/company/companyUi";
import {
  FILING_FILTERS,
  filterCompanyFilings,
  type FilingFilter,
  type RecentFiling,
} from "@/lib/companyOverview/filingsList";
import { formatDisplayDate } from "@/lib/formatDate";

const FILTER_LABEL: Record<FilingFilter, string> = {
  all: "All",
  "10-K": "10-K",
  "10-Q": "10-Q",
  "8-K": "8-K",
  form4: "Form 4 / Insider",
  proxy: "Proxy / Other",
};

export function CompanyFilingsPanel({ filings }: { filings: RecentFiling[] }) {
  const [filter, setFilter] = useState<FilingFilter>("all");
  const [query, setQuery] = useState("");
  const rows = useMemo(() => filterCompanyFilings(filings, filter, query), [filings, filter, query]);

  return (
    <div className={COMPANY_CARD}>
      <div className="text-sm font-semibold text-zinc-50">SEC Filings</div>
      <p className="mt-1 text-sm text-zinc-300">EDGAR submissions with report dates and direct document links.</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {FILING_FILTERS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={
              filter === key
                ? "rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-950"
                : "rounded-full border border-zinc-400 bg-zinc-900 px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            }
          >
            {FILTER_LABEL[key]}
          </button>
        ))}
      </div>
      <label className="mt-3 block">
        <span className={COMPANY_LABEL}>Search filings</span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Form, description, date, or accession"
          className={"mt-1 " + COMPANY_INPUT}
        />
      </label>
      {rows.length ? (
        <ul className="mt-3 divide-y divide-zinc-800">
          {rows.map((filing) => (
            <li key={filing.accessionNumber} className="flex flex-wrap items-start justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-zinc-400 bg-zinc-900 px-2 py-0.5 text-xs font-semibold text-zinc-50">
                    {filing.form}
                  </span>
                  <span className="text-zinc-100">{filing.description || filing.form}</span>
                </div>
                <div className="mt-1 text-xs text-zinc-300">
                  Filed {formatDisplayDate(filing.filingDate)}
                  {filing.reportDate ? ` · Period ${formatDisplayDate(filing.reportDate)}` : ""}
                </div>
              </div>
              <a
                href={filing.documentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 text-cyan-300 hover:underline"
              >
                Open on SEC EDGAR
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-zinc-300">
          {filings.length ? "No filings match this filter." : "No recent filings available."}
        </p>
      )}
    </div>
  );
}
