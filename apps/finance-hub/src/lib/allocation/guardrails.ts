import type Database from "better-sqlite3";

export type AllocationGuardrails = {
  maxSingleNamePct: number;
  minCashFloorUsd: number;
  routeTaxablePct: number;
  routeIraPct: number;
  route529Pct: number;
};

export type GuardrailNameWeight = {
  symbol: string;
  netDeltaMv: number;
  weight: number;
};

export type GuardrailEvaluation = {
  settings: AllocationGuardrails;
  householdNetDeltaMv: number;
  cashUsd: number;
  cashFloorBreached: boolean;
  maxName: GuardrailNameWeight | null;
  capBreached: boolean;
  routing: { taxable: number; ira: number; plan529: number };
};

export const DEFAULT_GUARDRAILS: AllocationGuardrails = {
  maxSingleNamePct: 0.25,
  minCashFloorUsd: 0,
  routeTaxablePct: 0.5,
  routeIraPct: 0.3,
  route529Pct: 0.2,
};

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function normalizeGuardrails(input: Partial<AllocationGuardrails> | null | undefined): AllocationGuardrails {
  const maxSingleNamePct = clamp01(input?.maxSingleNamePct ?? DEFAULT_GUARDRAILS.maxSingleNamePct);
  const minCashFloorUsd = Number.isFinite(input?.minCashFloorUsd) ? Math.max(0, input!.minCashFloorUsd!) : 0;
  let routeTaxablePct = clamp01(input?.routeTaxablePct ?? DEFAULT_GUARDRAILS.routeTaxablePct);
  let routeIraPct = clamp01(input?.routeIraPct ?? DEFAULT_GUARDRAILS.routeIraPct);
  let route529Pct = clamp01(input?.route529Pct ?? DEFAULT_GUARDRAILS.route529Pct);
  const sum = routeTaxablePct + routeIraPct + route529Pct;
  if (sum <= 0) {
    routeTaxablePct = DEFAULT_GUARDRAILS.routeTaxablePct;
    routeIraPct = DEFAULT_GUARDRAILS.routeIraPct;
    route529Pct = DEFAULT_GUARDRAILS.route529Pct;
  } else if (Math.abs(sum - 1) > 1e-9) {
    routeTaxablePct /= sum;
    routeIraPct /= sum;
    route529Pct /= sum;
  }
  return { maxSingleNamePct, minCashFloorUsd, routeTaxablePct, routeIraPct, route529Pct };
}

export function ensureGuardrailsSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS allocation_guardrails (
      id TEXT PRIMARY KEY DEFAULT 'default',
      max_single_name_pct REAL NOT NULL DEFAULT 0.25,
      min_cash_floor_usd REAL NOT NULL DEFAULT 0,
      route_taxable_pct REAL NOT NULL DEFAULT 0.5,
      route_ira_pct REAL NOT NULL DEFAULT 0.3,
      route_529_pct REAL NOT NULL DEFAULT 0.2,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

export function readGuardrails(db: Database.Database): AllocationGuardrails {
  ensureGuardrailsSchema(db);
  const row = db
    .prepare(
      `SELECT max_single_name_pct AS maxSingleNamePct, min_cash_floor_usd AS minCashFloorUsd,
              route_taxable_pct AS routeTaxablePct, route_ira_pct AS routeIraPct, route_529_pct AS route529Pct
       FROM allocation_guardrails WHERE id = 'default'`,
    )
    .get() as AllocationGuardrails | undefined;
  return normalizeGuardrails(row ?? DEFAULT_GUARDRAILS);
}

export function writeGuardrails(db: Database.Database, input: Partial<AllocationGuardrails>): AllocationGuardrails {
  const next = normalizeGuardrails({ ...readGuardrails(db), ...input });
  db.prepare(
    `INSERT INTO allocation_guardrails (
       id, max_single_name_pct, min_cash_floor_usd, route_taxable_pct, route_ira_pct, route_529_pct, updated_at
     ) VALUES ('default', @maxSingleNamePct, @minCashFloorUsd, @routeTaxablePct, @routeIraPct, @route529Pct, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
       max_single_name_pct = excluded.max_single_name_pct,
       min_cash_floor_usd = excluded.min_cash_floor_usd,
       route_taxable_pct = excluded.route_taxable_pct,
       route_ira_pct = excluded.route_ira_pct,
       route_529_pct = excluded.route_529_pct,
       updated_at = excluded.updated_at`,
  ).run(next);
  return next;
}

export function evaluateGuardrails(params: {
  settings: AllocationGuardrails;
  rows: Array<{ underlyingSymbol: string; spotMarketValue: number; syntheticMarketValue: number }>;
  cashUsd: number;
}): GuardrailEvaluation {
  const settings = normalizeGuardrails(params.settings);
  const householdNetDeltaMv = params.rows.reduce((sum, row) => sum + row.spotMarketValue + row.syntheticMarketValue, 0);
  let maxName: GuardrailNameWeight | null = null;
  for (const row of params.rows) {
    const netDeltaMv = row.spotMarketValue + row.syntheticMarketValue;
    const weight = householdNetDeltaMv !== 0 ? netDeltaMv / householdNetDeltaMv : 0;
    if (!maxName || Math.abs(weight) > Math.abs(maxName.weight)) {
      maxName = { symbol: row.underlyingSymbol, netDeltaMv, weight };
    }
  }
  const cashUsd = Number.isFinite(params.cashUsd) ? params.cashUsd : 0;
  return {
    settings,
    householdNetDeltaMv,
    cashUsd,
    cashFloorBreached: cashUsd + 1e-9 < settings.minCashFloorUsd,
    maxName,
    capBreached: maxName != null && Math.abs(maxName.weight) - 1e-12 > settings.maxSingleNamePct,
    routing: {
      taxable: settings.routeTaxablePct,
      ira: settings.routeIraPct,
      plan529: settings.route529Pct,
    },
  };
}

export function cashFromAssetClass(byAssetClass: Array<{ key: string; marketValue: number }>): number {
  return byAssetClass
    .filter((row) => row.key.trim().toLowerCase() === "cash")
    .reduce((sum, row) => sum + (Number.isFinite(row.marketValue) ? row.marketValue : 0), 0);
}
