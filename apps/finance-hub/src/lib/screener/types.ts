export const SCREENER_FIELDS = [
  "gics_sector",
  "industry",
  "blurb",
  "market_cap",
  "pe_trailing",
  "pe_forward",
  "peg",
  "ps_trailing",
  "ps_forward",
  "pe_schwab",
  "revenue_ttm",
  "eps_ttm",
  "corr_spy",
  "corr_qqq",
  "corr_joint",
  "corr_spy_3m",
  "corr_spy_1y",
  "corr_spy_3y",
  "corr_qqq_3m",
  "corr_qqq_1y",
  "corr_qqq_3y",
  "corr_joint_3m",
  "corr_joint_1y",
  "corr_joint_3y",
  "war_exposure",
  "sector_vendor",
  "industry_vendor",
] as const;

export type ScreenerField = (typeof SCREENER_FIELDS)[number];

export const CORR_WINDOWS = ["3m", "1y", "3y"] as const;
export type CorrWindow = (typeof CORR_WINDOWS)[number];

/** Stored separately per window so 3m, 1y, and 3y do not overwrite one row. */
export function corrStorageField(base: "corr_spy" | "corr_qqq" | "corr_joint", window: CorrWindow): ScreenerField {
  return `${base}_${window}`;
}

export const WAR_RATINGS = ["High", "Medium", "Low", "Beneficiary", "n/a"] as const;
export type WarRating = (typeof WAR_RATINGS)[number];

export const MARKET_CAP_BANDS = ["mega", "large", "mid", "small", "micro"] as const;
export type MarketCapBand = (typeof MARKET_CAP_BANDS)[number];

export type CorrBand = "H" | "M" | "L";

/** One cited reading. A blank cell is an observation that was never stored. */
export type ObservationInput = {
  field: ScreenerField;
  source: string;
  valueNum?: number | null;
  valueText?: string | null;
  asOf?: string | null;
  sourceUrl?: string | null;
  meta?: Record<string, unknown> | null;
};

export type StoredObservation = ObservationInput & {
  ticker: string;
  fetchedAt: string;
};

export type CitedPeer = {
  source: string;
  valueNum: number | null;
  valueText: string | null;
  asOf: string | null;
  sourceUrl: string | null;
  relativeGap: number | null;
  /** Same field, different classification system. Not a disagreement. */
  otherClassification: boolean;
};

export type Cited = {
  valueNum: number | null;
  valueText: string | null;
  source: string | null;
  asOf: string | null;
  fetchedAt: string | null;
  sourceUrl: string | null;
  meta: Record<string, unknown> | null;
  singleSource: boolean;
  disagreement: boolean;
  peers: CitedPeer[];
};

export type ScreenerFilters = {
  sectors: string[];
  marketCapBands: MarketCapBand[];
  sizeRankMax: number | null;
  corrWindow: CorrWindow;
  corrTarget: "spy" | "qqq" | "joint" | "both";
  corrBand: CorrBand | null;
  corrMin: number | null;
  corrMax: number | null;
  peTrailingMin: number | null;
  peTrailingMax: number | null;
  peForwardMin: number | null;
  peForwardMax: number | null;
  pegMin: number | null;
  pegMax: number | null;
  /** When false, pegMax is exclusive (the built-in PEG<1.5 screen). */
  pegMaxInclusive: boolean;
  psTrailingMin: number | null;
  psTrailingMax: number | null;
  psForwardMin: number | null;
  psForwardMax: number | null;
  fwdEpsMin: number | null;
  fwdEpsMax: number | null;
  fwdPeMin: number | null;
  fwdPeMax: number | null;
  fwdRevMin: number | null;
  fwdRevMax: number | null;
  fwdRevGrowthMin: number | null;
  fwdRevGrowthMax: number | null;
  fwdEbitdaMin: number | null;
  fwdEbitdaMax: number | null;
  impliedFcfMin: number | null;
  impliedFcfMax: number | null;
  impliedFcfYieldMin: number | null;
  impliedFcfYieldMax: number | null;
  warExposure: WarRating[];
  /** Hide constituents that have no cited figure yet. */
  requireCited: boolean;
};

export type ScreenerRow = {
  ticker: string;
  name: string | null;
  inSp500: boolean;
  origin: string;
  cik: number | null;
  sector: Cited;
  industry: Cited;
  blurb: Cited;
  marketCap: Cited;
  peTrailing: Cited;
  peForward: Cited;
  peg: Cited;
  psTrailing: Cited;
  psForward: Cited;
  peSchwab: Cited;
  revenueTtm: Cited;
  epsTtm: Cited;
  fwdEpsFy1: Cited;
  fwdPe: Cited;
  fwdRevFy1: Cited;
  fwdRevGrowthPct: Cited;
  fwdEbitdaFy1: Cited;
  impliedFwdFcf: Cited;
  impliedFwdFcfYieldPct: Cited;
  corrSpy: Record<CorrWindow, Cited>;
  corrQqq: Record<CorrWindow, Cited>;
  corrJoint: Record<CorrWindow, Cited>;
  war: Cited;
  warUnverified: boolean;
  warNote: string | null;
  sizeRank: number | null;
};

export type ScreenerPreset = {
  id: string;
  name: string;
  filters: ScreenerFilters;
  builtIn: boolean;
};

export type SourceAvailability = {
  id: string;
  label: string;
  env: string | null;
  state: "ready" | "skipped";
  detail: string;
};

export type ScreenerPageData = {
  name: string;
  rows: ScreenerRow[];
  presets: ScreenerPreset[];
  sources: SourceAvailability[];
  universe: {
    sp500Count: number;
    sp500Url: string;
    sp500RevisionUrl: string;
    sp500RevisionTimestamp: string;
    sp500RetrievedOn: string;
    figuresAsOf: string;
    figuresAsOfDetail: string;
    reportOnlyTickers: string[];
  };
  joint: {
    ready: boolean;
    note: string;
    positionsAsOf: string | null;
    stockOnly: boolean;
  };
  householdTickers: string[];
  forwardConsensus: {
    cached: number;
    missing: number;
  };
  generatedAt: string;
};

export const EMPTY_CITED: Cited = {
  valueNum: null,
  valueText: null,
  source: null,
  asOf: null,
  fetchedAt: null,
  sourceUrl: null,
  meta: null,
  singleSource: false,
  disagreement: false,
  peers: [],
};
