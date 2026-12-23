import type { EarningsPrint } from "@/lib/companyOverview/earningsBeat";
import type { RecentFiling } from "@/lib/companyOverview/filingsList";
import type { CompanyStats } from "@/lib/companyOverview/mergeFundamentals";
import type { ValuationCheckPayload } from "@/lib/companyOverview/valuationCheck";

export type CompanyProfileView = {
  companyName: string | null;
  exchange: string | null;
  sector: string | null;
  industry: string | null;
  ceo: string | null;
  hq: string | null;
  founded: string | null;
  ipoDate: string | null;
  website: string | null;
  cik: string | null;
  isin: string | null;
  description: string | null;
  employees: number | null;
  employeesYearAgo: number | null;
};

export type CompanyEarningsView = {
  nextDate: string | null;
  nextTime: string | null;
  epsEstimate: number | null;
  revenueEstimate: number | null;
  epsEstimateSource: string | null;
  revenueEstimateSource: string | null;
  history: EarningsPrint[];
};

export type CompanyOverviewPayload = {
  ok: true;
  symbol: string;
  profile: CompanyProfileView;
  stats: CompanyStats;
  earnings: CompanyEarningsView;
  filings: RecentFiling[];
  peers: string[];
  sources: {
    schwab: boolean;
    yahoo: boolean;
    sec: boolean;
    finnhub: boolean;
    localEarnings: boolean;
    fmp: boolean;
  };
  valuationCheck: ValuationCheckPayload;
};
