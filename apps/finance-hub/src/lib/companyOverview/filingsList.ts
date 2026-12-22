/** Client-safe EDGAR URL builder. Do not import edgarSubmissions here — that module pulls Node fs. */
function edgarDocumentUrl(cik: number, accessionNumber: string, primaryDocument: string): string {
  const accNoDash = accessionNumber.replace(/-/g, "");
  const cikPath = String(cik).replace(/^0+/, "") || "0";
  return `https://www.sec.gov/Archives/edgar/data/${cikPath}/${accNoDash}/${primaryDocument}`;
}

export type RecentFiling = {
  form: string;
  filingDate: string;
  reportDate: string | null;
  description: string | null;
  accessionNumber: string;
  primaryDocument: string;
  documentUrl: string;
};

export type SubmissionsRecent = {
  form?: string[];
  filingDate?: string[];
  reportDate?: string[];
  accessionNumber?: string[];
  primaryDocument?: string[];
  primaryDocDescription?: string[];
};

export const FILING_FILTERS = ["all", "10-K", "10-Q", "8-K", "form4", "proxy"] as const;
export type FilingFilter = (typeof FILING_FILTERS)[number];

const OPERATING_FORMS = new Set([
  "10-K",
  "10-K/A",
  "10-Q",
  "10-Q/A",
  "20-F",
  "20-F/A",
  "8-K",
  "8-K/A",
  "S-1",
  "S-1/A",
  "DEF 14A",
  "6-K",
]);

const ANNUAL_FORMS = new Set(["10-K", "10-K/A", "20-F", "20-F/A", "40-F", "40-F/A"]);
const QUARTERLY_FORMS = new Set(["10-Q", "10-Q/A"]);
const CURRENT_FORMS = new Set(["8-K", "8-K/A", "6-K", "6-K/A"]);
const INSIDER_FORMS = new Set(["3", "3/A", "4", "4/A", "5", "5/A", "144", "144/A"]);

function collectFilings(recent: SubmissionsRecent, cik: number): RecentFiling[] {
  const forms = recent.form ?? [];
  const dates = recent.filingDate ?? [];
  const reports = recent.reportDate ?? [];
  const accessions = recent.accessionNumber ?? [];
  const docs = recent.primaryDocument ?? [];
  const descriptions = recent.primaryDocDescription ?? [];
  const n = Math.min(forms.length, dates.length, accessions.length, docs.length);
  const out: RecentFiling[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < n; i++) {
    const form = (forms[i] ?? "").trim();
    const filingDate = (dates[i] ?? "").trim();
    const accessionNumber = (accessions[i] ?? "").trim();
    const primaryDocument = (docs[i] ?? "").trim();
    if (!form || !filingDate || !accessionNumber || !primaryDocument) continue;
    if (seen.has(accessionNumber)) continue;
    seen.add(accessionNumber);
    const reportDate = (reports[i] ?? "").trim();
    const description = (descriptions[i] ?? "").trim();
    out.push({
      form,
      filingDate,
      reportDate: reportDate || null,
      description: description || null,
      accessionNumber,
      primaryDocument,
      documentUrl: edgarDocumentUrl(cik, accessionNumber, primaryDocument),
    });
  }
  return out;
}

/**
 * Recent filings with operating reports first (10-K/10-Q/8-K), then other forms.
 * Newest-first order is preserved inside each group. Direct EDGAR document URLs.
 */
export function listRecentFilings(recent: SubmissionsRecent, cik: number, limit = 25): RecentFiling[] {
  const rows = collectFilings(recent, cik);
  const operating = rows.filter((row) => OPERATING_FORMS.has(row.form));
  const other = rows.filter((row) => !OPERATING_FORMS.has(row.form));
  return [...operating, ...other].slice(0, limit);
}

/** Newest-first filings for the company Filings tab. */
export function listCompanyFilings(recent: SubmissionsRecent, cik: number, limit = 200): RecentFiling[] {
  return collectFilings(recent, cik).slice(0, limit);
}

function filingSearchAliases(form: string): string {
  if (filingMatchesFilter(form, "10-K")) return "annual 10k 10-k";
  if (filingMatchesFilter(form, "10-Q")) return "quarter quarterly 10q 10-q";
  if (filingMatchesFilter(form, "8-K")) return "current 8k 8-k";
  if (filingMatchesFilter(form, "form4")) return "insider form 4 form4 144";
  return "proxy other";
}

export function filingMatchesFilter(form: string, filter: FilingFilter): boolean {
  const normalized = form.trim().toUpperCase();
  if (filter === "all") return true;
  if (filter === "10-K") return ANNUAL_FORMS.has(normalized) || ANNUAL_FORMS.has(form.trim());
  if (filter === "10-Q") return QUARTERLY_FORMS.has(normalized) || QUARTERLY_FORMS.has(form.trim());
  if (filter === "8-K") return CURRENT_FORMS.has(normalized) || CURRENT_FORMS.has(form.trim());
  if (filter === "form4") return INSIDER_FORMS.has(normalized) || INSIDER_FORMS.has(form.trim());
  const annual = ANNUAL_FORMS.has(form.trim()) || ANNUAL_FORMS.has(normalized);
  const quarterly = QUARTERLY_FORMS.has(form.trim()) || QUARTERLY_FORMS.has(normalized);
  const current = CURRENT_FORMS.has(form.trim()) || CURRENT_FORMS.has(normalized);
  const insider = INSIDER_FORMS.has(form.trim()) || INSIDER_FORMS.has(normalized);
  return !annual && !quarterly && !current && !insider;
}

export function filterCompanyFilings(
  filings: readonly RecentFiling[],
  filter: FilingFilter,
  query: string,
): RecentFiling[] {
  const q = query.trim().toLowerCase();
  return filings.filter((filing) => {
    if (!filingMatchesFilter(filing.form, filter)) return false;
    if (!q) return true;
    const aliases = filingSearchAliases(filing.form);
    const hay = [filing.form, filing.description, filing.filingDate, filing.reportDate, filing.accessionNumber, aliases]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

export function secEdgarCompanyUrl(cik: number): string {
  const padded = String(Math.trunc(cik)).padStart(10, "0");
  return `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${padded}&owner=exclude&count=40`;
}
