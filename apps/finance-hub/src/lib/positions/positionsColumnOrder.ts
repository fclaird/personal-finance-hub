/** Shared position-table column ids (drag order propagates across all position tables). */
export type PositionsColumnId =
  | "account"
  | "symbol"
  | "quantity"
  | "price"
  | "costShare"
  | "costBasis"
  | "unrealizedPnl"
  | "unrealizedPnlPct"
  | "dayPnl"
  | "marketValue"
  | "marginSecured"
  | "roi"
  | "annualizedRoi"
  | "purchaseDate"
  | "delta"
  | "gamma"
  | "theta"
  | "positionTheta"
  | "dte"
  | "intrinsic"
  | "extrinsic"
  | "syntheticShares";

export const POSITIONS_COLUMN_DEFAULT_ORDER: readonly PositionsColumnId[] = [
  "account",
  "symbol",
  "quantity",
  "price",
  "costShare",
  "costBasis",
  "unrealizedPnl",
  "unrealizedPnlPct",
  "dayPnl",
  "marketValue",
  "marginSecured",
  "roi",
  "annualizedRoi",
  "purchaseDate",
  "delta",
  "gamma",
  "theta",
  "positionTheta",
  "dte",
  "intrinsic",
  "extrinsic",
  "syntheticShares",
];

export const POSITIONS_COLUMN_ORDER_STORAGE_KEY = "positions:column_order:v3";

export const POSITIONS_COLUMN_ORDER_LEGACY_KEYS = [
  "positions:column_order:v2",
  "positions:grouped:v1:withAccount",
  "positions:grouped:v1:noAccount",
] as const;

export const POSITIONS_COLUMN_LABEL: Record<PositionsColumnId, string> = {
  account: "Account",
  symbol: "Symbol",
  quantity: "Qty",
  price: "Mark",
  costShare: "Cost/share",
  costBasis: "Cost basis",
  unrealizedPnl: "Unreal.\u00A0P&L",
  unrealizedPnlPct: "Unreal.\u00A0%",
  dayPnl: "Today P&L",
  marketValue: "Market\u00A0value",
  marginSecured: "Margin $ secured",
  roi: "ROI",
  annualizedRoi: "Ann. ROI",
  purchaseDate: "Purchased",
  delta: "Delta",
  gamma: "Gamma",
  theta: "Theta",
  positionTheta: "Pos theta",
  dte: "DTE",
  intrinsic: "Intrinsic",
  extrinsic: "Extrinsic",
  syntheticShares: "Synth\u00A0sh",
};

/** Sortable data columns (excludes account / syntheticShares). */
export type PositionsSortColumn = Exclude<PositionsColumnId, "account" | "syntheticShares">;

export const POSITIONS_SORT_COLUMNS: readonly PositionsSortColumn[] = POSITIONS_COLUMN_DEFAULT_ORDER.filter(
  (c): c is PositionsSortColumn => c !== "account" && c !== "syntheticShares",
);
