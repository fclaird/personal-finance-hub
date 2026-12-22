import { edgarDocumentUrl } from "@/lib/sec/edgarSubmissions";

export type RecentFiling = {
  form: string;
  filingDate: string;
  accessionNumber: string;
  primaryDocument: string;
  documentUrl: string;
};

type SubmissionsRecent = {
  form?: string[];
  filingDate?: string[];
  accessionNumber?: string[];
  primaryDocument?: string[];
};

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

function collectFilings(recent: SubmissionsRecent, cik: number): RecentFiling[] {
  const forms = recent.form ?? [];
  const dates = recent.filingDate ?? [];
  const accessions = recent.accessionNumber ?? [];
  const docs = recent.primaryDocument ?? [];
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
    out.push({
      form,
      filingDate,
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

export function secEdgarCompanyUrl(cik: number): string {
  const padded = String(Math.trunc(cik)).padStart(10, "0");
  return `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${padded}&owner=exclude&count=40`;
}
