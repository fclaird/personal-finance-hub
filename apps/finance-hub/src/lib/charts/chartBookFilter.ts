/** A chart-list row. Built from the positions payload or a holdings query. */
export type ChartAccountRef = {
  id: string;
  name?: string | null;
  nickname?: string | null;
  type?: string | null;
  accountBucket?: string | null;
};

export type ChartPositionRef = {
  accountId?: string | null;
  symbol?: string | null;
  securityName?: string | null;
  securityType?: string | null;
  assetType?: string | null;
  quantity?: number | null;
  metadataJson?: string | null;
};

const PLAN_529 = /\b529\b/i;

export function chartSymbolKey(raw: string | null | undefined): string {
  return (raw ?? "").trim().toUpperCase().replace(/\./g, "-");
}

/** 529 from the account bucket, or from the name, nickname, or type when the bucket was never set. */
export function accountIs529(account: ChartAccountRef | null | undefined): boolean {
  if (!account) return false;
  if ((account.accountBucket ?? "").trim().toLowerCase() === "529") return true;
  return PLAN_529.test(`${account.name ?? ""} ${account.nickname ?? ""} ${account.type ?? ""}`);
}

export function assetTypeFromMetadata(metadataJson: string | null | undefined): string | null {
  if (!metadataJson) return null;
  try {
    const meta = JSON.parse(metadataJson) as { instrument?: { assetType?: unknown }; assetType?: unknown };
    const raw = meta.instrument?.assetType ?? meta.assetType;
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function assetTypeOf(row: ChartPositionRef): string {
  return (row.assetType ?? assetTypeFromMetadata(row.metadataJson) ?? "").toUpperCase();
}

function isEtf(row: ChartPositionRef): boolean {
  const asset = assetTypeOf(row);
  if (asset === "ETF" || asset.includes("EXCHANGE_TRADED") || asset.includes("COLLECTIVE_INVESTMENT")) return true;
  return /\betf\b/i.test(row.securityName ?? "");
}

function isMutualFund(row: ChartPositionRef): boolean {
  if (isEtf(row)) return false;
  const type = (row.securityType ?? "").toLowerCase();
  if (assetTypeOf(row).includes("MUTUAL_FUND")) return true;
  return type === "fund";
}

function mentionsVanguard(row: ChartPositionRef, account: ChartAccountRef | undefined): boolean {
  return `${row.securityName ?? ""} ${account?.name ?? ""} ${account?.nickname ?? ""} ${row.metadataJson ?? ""}`
    .toLowerCase()
    .includes("vanguard");
}

/**
 * Symbols to drop from the Charts book list and from up/down on that list.
 * A ticker stays when any non-529 account also holds it.
 * Vanguard mutual funds are the 529 account's fund lots whose name, metadata, or account says Vanguard, and that are not ETFs.
 */
export function hiddenChartBookSymbols(
  positions: readonly ChartPositionRef[],
  accounts: readonly ChartAccountRef[],
): Set<string> {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const candidates = new Set<string>();
  const heldOutside = new Set<string>();
  for (const row of positions) {
    const symbol = chartSymbolKey(row.symbol);
    if (!symbol || symbol === "CASH" || symbol === "UNKNOWN") continue;
    const type = (row.securityType ?? "").toLowerCase();
    if (type === "option" || type === "cash") continue;
    if (row.quantity === 0) continue;
    const account = row.accountId ? byId.get(row.accountId) : undefined;
    const planFund = accountIs529(account) && isMutualFund(row) && mentionsVanguard(row, account);
    if (planFund) {
      candidates.add(symbol);
      continue;
    }
    heldOutside.add(symbol);
  }
  for (const symbol of heldOutside) candidates.delete(symbol);
  return candidates;
}
