export type NetWorthProperty = {
  officialValue: number | null;
  /** Latest reading or purchase used when no official monthly value exists. */
  estimatedValue?: number | null;
  loanBalance: number;
};

export type NetWorthStrip = {
  status: "ready" | "estimated" | "incomplete";
  investable: number;
  realEstateAssets: number | null;
  mortgage: number;
  netWorth: number | null;
  estimated: boolean;
};

function finitePositive(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) && value > 0 ? value : null;
}

function propertyValue(property: NetWorthProperty): { value: number; estimated: boolean } | null {
  const official = finitePositive(property.officialValue);
  if (official != null) return { value: official, estimated: false };
  const estimated = finitePositive(property.estimatedValue ?? null);
  if (estimated != null) return { value: estimated, estimated: true };
  return null;
}

/**
 * Net worth is investable assets plus real-estate market value minus mortgage principal.
 * When a property lacks an official value, a provisional estimate is used and flagged.
 */
export function composeNetWorth(investable: number, properties: NetWorthProperty[]): NetWorthStrip {
  const mortgage = properties.reduce((sum, property) => sum + property.loanBalance, 0);
  if (properties.length === 0) {
    return { status: "incomplete", investable, realEstateAssets: null, mortgage, netWorth: null, estimated: false };
  }

  let realEstateAssets = 0;
  let estimated = false;
  for (const property of properties) {
    const resolved = propertyValue(property);
    if (!resolved) {
      return { status: "incomplete", investable, realEstateAssets: null, mortgage, netWorth: null, estimated: false };
    }
    realEstateAssets += resolved.value;
    if (resolved.estimated) estimated = true;
  }

  return {
    status: estimated ? "estimated" : "ready",
    investable,
    realEstateAssets,
    mortgage,
    netWorth: investable + realEstateAssets - mortgage,
    estimated,
  };
}
