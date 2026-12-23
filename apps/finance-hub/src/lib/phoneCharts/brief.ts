import { phoneSymbol } from "@/lib/phoneCharts/protocol";

export type PhoneBriefNews = {
  title: string;
  publisher: string | null;
  link: string;
  publishedAt: string | null;
};

export type PhoneBrief = {
  ok: true;
  symbol: string;
  asOf: string;
  name: string | null;
  sector: string | null;
  industry: string | null;
  summary: string | null;
  fiftyTwoWeekLow: number | null;
  fiftyTwoWeekHigh: number | null;
  marketCap: number | null;
  forwardPe: number | null;
  nextEarningsDate: string | null;
  news: PhoneBriefNews[];
};

const YAHOO_UA = "Mozilla/5.0 (compatible; FinanceHubPhoneCharts/1.0)";
const SUMMARY_MODULES = "assetProfile,summaryDetail,defaultKeyStatistics,calendarEvents,price";

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function rawOf(value: unknown): number | null {
  if (value && typeof value === "object" && "raw" in value) return num((value as { raw?: unknown }).raw);
  return num(value);
}

function textOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function positive(value: number | null): number | null {
  return value != null && value > 0 ? value : null;
}

function isoFromUnix(value: unknown): string | null {
  const n = rawOf(value);
  if (n == null || n <= 0) return null;
  const ms = n > 1e12 ? n : n * 1000;
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function ymdFromUnix(value: unknown): string | null {
  const iso = isoFromUnix(value);
  return iso ? iso.slice(0, 10) : null;
}

function httpsLink(value: unknown): string | null {
  const link = textOf(value);
  if (!link) return null;
  if (/^https:\/\//i.test(link)) return link;
  if (/^http:\/\//i.test(link)) return `https://${link.slice(7)}`;
  return null;
}

export function emptyPhoneBrief(symbol: string, asOf: string): PhoneBrief {
  return {
    ok: true,
    symbol,
    asOf,
    name: null,
    sector: null,
    industry: null,
    summary: null,
    fiftyTwoWeekLow: null,
    fiftyTwoWeekHigh: null,
    marketCap: null,
    forwardPe: null,
    nextEarningsDate: null,
    news: [],
  };
}

function parseNewsItem(raw: unknown): PhoneBriefNews | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const title = textOf(row.title);
  const link = httpsLink(row.link) ?? httpsLink(row.url);
  if (!title || !link) return null;
  return {
    title,
    publisher: textOf(row.publisher) ?? textOf(row.publisherName),
    link,
    publishedAt: isoFromUnix(row.providerPublishTime) ?? isoFromUnix(row.pubDate) ?? textOf(row.publishedAt),
  };
}

function newsFromSearch(payload: unknown): PhoneBriefNews[] {
  if (!payload || typeof payload !== "object") return [];
  const news = (payload as { news?: unknown }).news;
  if (!Array.isArray(news)) return [];
  const out: PhoneBriefNews[] = [];
  for (const item of news) {
    const parsed = parseNewsItem(item);
    if (!parsed) continue;
    if (out.some((row) => row.link === parsed.link || row.title === parsed.title)) continue;
    out.push(parsed);
    if (out.length >= 6) break;
  }
  return out;
}

function earningsFromCalendar(calendar: Record<string, unknown> | undefined): string | null {
  if (!calendar) return null;
  const earnings = calendar.earnings;
  if (!earnings || typeof earnings !== "object") return null;
  const dates = (earnings as { earningsDate?: unknown }).earningsDate;
  if (Array.isArray(dates) && dates.length > 0) return ymdFromUnix(dates[0]) ?? textOf(dates[0]);
  return ymdFromUnix(dates);
}

/** Merge Yahoo quoteSummary, chart meta, and search news. Missing fields stay null. */
export function briefFromYahooPayloads(input: {
  symbol: string;
  asOf: string;
  summary?: unknown;
  chart?: unknown;
  search?: unknown;
}): PhoneBrief {
  const brief = emptyPhoneBrief(input.symbol, input.asOf);
  const summaryRoot = input.summary && typeof input.summary === "object" ? (input.summary as { quoteSummary?: { result?: unknown[] } }) : null;
  const row = summaryRoot?.quoteSummary?.result?.[0];
  if (row && typeof row === "object") {
    const modules = row as Record<string, unknown>;
    const price = (modules.price ?? {}) as Record<string, unknown>;
    const profile = (modules.assetProfile ?? {}) as Record<string, unknown>;
    const stats = (modules.defaultKeyStatistics ?? {}) as Record<string, unknown>;
    const detail = (modules.summaryDetail ?? {}) as Record<string, unknown>;
    const calendar = (modules.calendarEvents ?? {}) as Record<string, unknown>;
    brief.name = textOf(price.longName) ?? textOf(price.shortName);
    brief.sector = textOf(profile.sector);
    brief.industry = textOf(profile.industry);
    brief.summary = textOf(profile.longBusinessSummary);
    brief.fiftyTwoWeekLow = positive(rawOf(detail.fiftyTwoWeekLow) ?? rawOf(price.fiftyTwoWeekLow));
    brief.fiftyTwoWeekHigh = positive(rawOf(detail.fiftyTwoWeekHigh) ?? rawOf(price.fiftyTwoWeekHigh));
    brief.marketCap = positive(rawOf(price.marketCap) ?? rawOf(detail.marketCap));
    brief.forwardPe = rawOf(stats.forwardPE) ?? rawOf(detail.forwardPE);
    brief.nextEarningsDate = earningsFromCalendar(calendar);
  }

  const chartRoot = input.chart && typeof input.chart === "object" ? (input.chart as { chart?: { result?: unknown[] } }) : null;
  const chart = chartRoot?.chart?.result?.[0];
  if (chart && typeof chart === "object") {
    const meta = ((chart as { meta?: unknown }).meta ?? {}) as Record<string, unknown>;
    brief.name = brief.name ?? textOf(meta.longName) ?? textOf(meta.shortName);
    brief.fiftyTwoWeekLow = brief.fiftyTwoWeekLow ?? positive(rawOf(meta.fiftyTwoWeekLow));
    brief.fiftyTwoWeekHigh = brief.fiftyTwoWeekHigh ?? positive(rawOf(meta.fiftyTwoWeekHigh));
  }

  const search = input.search && typeof input.search === "object" ? (input.search as { quotes?: unknown[] }) : null;
  const quote = Array.isArray(search?.quotes) ? search!.quotes![0] : null;
  if (quote && typeof quote === "object") {
    const item = quote as Record<string, unknown>;
    brief.name = brief.name ?? textOf(item.longname) ?? textOf(item.shortname);
    brief.sector = brief.sector ?? textOf(item.sector);
    brief.industry = brief.industry ?? textOf(item.industry);
  }
  brief.news = newsFromSearch(input.search);
  return brief;
}

type YahooSession = { crumb: string; cookie: string; at: number };
let yahooSession: YahooSession | null = null;
const CRUMB_TTL_MS = 20 * 60 * 1000;

function cookieHeader(response: Response, prior = ""): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const lines =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : response.headers.get("set-cookie")
        ? [response.headers.get("set-cookie")!]
        : [];
  const jar = new Map<string, string>();
  for (const part of prior.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq > 0) jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  for (const line of lines) {
    const first = (line.split(";")[0] ?? "").trim();
    const eq = first.indexOf("=");
    if (eq > 0) jar.set(first.slice(0, eq), first.slice(eq + 1));
  }
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

async function yahooFetch(url: string, fetchImpl: typeof fetch, cookie = ""): Promise<Response | null> {
  try {
    return await fetchImpl(url, {
      headers: {
        accept: "application/json,text/plain,*/*",
        "user-agent": YAHOO_UA,
        ...(cookie ? { cookie } : {}),
      },
    });
  } catch {
    return null;
  }
}

async function yahooCrumb(fetchImpl: typeof fetch, now: number): Promise<YahooSession | null> {
  if (yahooSession && now - yahooSession.at < CRUMB_TTL_MS) return yahooSession;
  // finance.yahoo.com sends oversized headers that Node fetch rejects. fc.yahoo.com sets the crumb cookie.
  const home = await yahooFetch("https://fc.yahoo.com", fetchImpl);
  if (!home) return null;
  const cookie = cookieHeader(home);
  const crumbRes = await yahooFetch("https://query1.finance.yahoo.com/v1/test/getcrumb", fetchImpl, cookie);
  if (!crumbRes || !crumbRes.ok) return null;
  const crumb = (await crumbRes.text()).trim();
  if (!crumb || crumb.includes("<") || crumb.includes(" ") || crumb.length > 40) return null;
  yahooSession = { crumb, cookie: cookieHeader(crumbRes, cookie), at: now };
  return yahooSession;
}

async function fetchJson(url: string, fetchImpl: typeof fetch, cookie = ""): Promise<unknown | null> {
  try {
    const response = await yahooFetch(url, fetchImpl, cookie);
    if (!response || !response.ok) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

/** Test hook. */
export function resetYahooBriefSession(): void {
  yahooSession = null;
}

export function yahooBriefUrls(symbol: string, crumb?: string): { summary: string; chart: string; search: string } {
  const encoded = encodeURIComponent(symbol);
  const crumbQuery = crumb ? `&crumb=${encodeURIComponent(crumb)}` : "";
  return {
    summary: `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encoded}?modules=${encodeURIComponent(SUMMARY_MODULES)}${crumbQuery}`,
    chart: `https://query2.finance.yahoo.com/v8/finance/chart/${encoded}?interval=1d&range=1y`,
    search: `https://query2.finance.yahoo.com/v1/finance/search?q=${encoded}&quotesCount=1&newsCount=6&listsCount=0`,
  };
}

/** Live public Yahoo profile, stats, and headlines. Never throws. */
export async function fetchYahooBrief(
  symbol: string,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<PhoneBrief> {
  const clean = phoneSymbol(symbol);
  const asOf = new Date(now()).toISOString();
  if (!clean) return emptyPhoneBrief(symbol.trim().toUpperCase() || "UNKNOWN", asOf);
  const session = await yahooCrumb(fetchImpl, now());
  const urls = yahooBriefUrls(clean, session?.crumb);
  const [summary, chart, search] = await Promise.all([
    fetchJson(urls.summary, fetchImpl, session?.cookie ?? ""),
    fetchJson(urls.chart, fetchImpl),
    fetchJson(urls.search, fetchImpl),
  ]);
  return briefFromYahooPayloads({ symbol: clean, asOf, summary, chart, search });
}

export function briefKvNeedsWrite(asOf: string | null | undefined, now: number, maxAgeMs: number): boolean {
  if (!asOf) return true;
  const parsed = Date.parse(asOf);
  if (!Number.isFinite(parsed)) return true;
  const age = now - parsed;
  if (!Number.isFinite(age) || age < 0) return true;
  return age >= maxAgeMs;
}

export function briefCacheFresh(asOf: string | null | undefined, now: number, maxAgeMs: number): boolean {
  if (!asOf) return false;
  const parsed = Date.parse(asOf);
  if (!Number.isFinite(parsed)) return false;
  const age = now - parsed;
  return Number.isFinite(age) && age >= 0 && age < maxAgeMs;
}
