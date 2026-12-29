import { optionMarginRoiForRow } from "@/lib/options/optionMarginRoiDisplay";

export type PositionDisplayRow = {
  securityType: string;
  quantity: number;
  price: number | null;
  averagePrice?: number | null;
  marketValue: number | null;
  schwabDayProfitLoss?: number | null;
  contractMultiplier?: number | null;
  optionStrike?: number | null;
  dte?: number | null;
  isManual?: boolean;
  purchaseDate?: string | null;
  asOf?: string | null;
};

function finite(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Live mark / last. Never the purchase cost. */
export function positionMarkPrice(row: PositionDisplayRow): number | null {
  return finite(row.price);
}

/** Purchase / average cost per share or per option premium share. */
export function positionCostShare(row: PositionDisplayRow): number | null {
  const avg = finite(row.averagePrice);
  if (avg != null) return avg;
  if (row.isManual) return finite(row.price);
  return null;
}

export function positionContractMultiplier(row: Pick<PositionDisplayRow, "securityType" | "contractMultiplier">): number {
  if (row.securityType !== "option") return 1;
  const m = finite(row.contractMultiplier);
  return m != null && m > 0 ? m : 100;
}

/** Cost basis in dollars: cost/share × quantity × contract multiplier. */
export function positionCostBasis(row: PositionDisplayRow): number | null {
  const cost = positionCostShare(row);
  if (cost == null || !Number.isFinite(row.quantity)) return null;
  return cost * row.quantity * positionContractMultiplier(row);
}

export function positionUnrealizedPnl(row: PositionDisplayRow): number | null {
  const mv = finite(row.marketValue);
  const basis = positionCostBasis(row);
  if (mv == null || basis == null) return null;
  return mv - basis;
}

export function positionUnrealizedPnlPct(row: PositionDisplayRow): number | null {
  const pnl = positionUnrealizedPnl(row);
  const basis = positionCostBasis(row);
  if (pnl == null || basis == null || basis === 0) return null;
  return (pnl / Math.abs(basis)) * 100;
}

export function positionDayPnl(row: PositionDisplayRow): number | null {
  return finite(row.schwabDayProfitLoss);
}

export function positionMarginSecured(row: PositionDisplayRow): number | null {
  return optionMarginRoiForRow({
    securityType: row.securityType,
    quantity: row.quantity,
    optionStrike: row.optionStrike ?? null,
    averagePrice: row.averagePrice,
    dte: row.dte ?? null,
  })?.marginSecured ?? null;
}

export function positionRoiPct(row: PositionDisplayRow): number | null {
  if (row.securityType !== "option") return positionUnrealizedPnlPct(row);
  return optionMarginRoiForRow({
    securityType: row.securityType,
    quantity: row.quantity,
    optionStrike: row.optionStrike ?? null,
    averagePrice: row.averagePrice,
    dte: row.dte ?? null,
  })?.roiPct ?? null;
}

export function positionAnnualizedRoiPct(row: PositionDisplayRow): number | null {
  if (row.securityType !== "option") {
    const roi = positionUnrealizedPnlPct(row);
    const start = (row.purchaseDate ?? "").slice(0, 10);
    if (roi == null || !/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
    const end = (row.asOf ?? new Date().toISOString()).slice(0, 10);
    const days = Math.max(1, (Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86_400_000);
    if (!Number.isFinite(days)) return null;
    return roi * (365 / days);
  }
  return optionMarginRoiForRow({
    securityType: row.securityType,
    quantity: row.quantity,
    optionStrike: row.optionStrike ?? null,
    averagePrice: row.averagePrice,
    dte: row.dte ?? null,
  })?.annualizedRoiPct ?? null;
}

/**
 * Live underlying spot for grouping / synthetic MV.
 * Prefer the quote map, then mark-to-market (MV / qty), then a non-manual mark.
 * Manual purchase cost must never override a live spot.
 */
export function underlyingSpotPrice(input: {
  underlying: string;
  rows: ReadonlyArray<PositionDisplayRow & { symbol?: string }>;
  underPx: Map<string, number>;
}): number | null {
  const quoted = input.underPx.get(input.underlying);
  if (quoted != null && Number.isFinite(quoted) && quoted > 0) return quoted;

  let qty = 0;
  let mv = 0;
  let markPx: number | null = null;
  for (const r of input.rows) {
    if (r.securityType === "option" || r.securityType === "cash") continue;
    qty += Number.isFinite(r.quantity) ? r.quantity : 0;
    mv += finite(r.marketValue) ?? 0;
    const mark = positionMarkPrice(r);
    if (mark != null && mark > 0 && !r.isManual) markPx = mark;
    else if (mark != null && mark > 0 && r.isManual && finite(r.marketValue) != null) markPx = mark;
  }
  if (qty !== 0 && mv !== 0) {
    const implied = mv / qty;
    if (Number.isFinite(implied) && implied > 0) return implied;
  }
  return markPx;
}
