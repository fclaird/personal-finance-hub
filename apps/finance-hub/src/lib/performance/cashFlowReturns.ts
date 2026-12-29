export type ExternalCashFlow = {
  /** YYYY-MM-DD */
  date: string;
  /** Positive = deposit into the portfolio; negative = withdrawal. */
  amount: number;
};

export type PortfolioValuePoint = {
  date: string;
  value: number;
};

export type CashFlowAdjustedReturns = {
  twrPct: number | null;
  mwrPct: number | null;
  cashFlowHistoryPresent: boolean;
  adjustedPortfolioPct: number[];
};

function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`);
  return ms / 86_400_000;
}

const MIN_TWR_START_VALUE = 1;
const MAX_FLOW_SHARE_OF_VALUE = 0.5;

/** True when a sub-period start is near zero or the flow is too large versus value to compound. */
export function twrSubperiodUnsafe(startValue: number, endValue: number, flow: number): boolean {
  if (!(startValue > MIN_TWR_START_VALUE) || !Number.isFinite(endValue) || !Number.isFinite(flow)) return true;
  const scale = Math.max(Math.abs(startValue), Math.abs(endValue), MIN_TWR_START_VALUE);
  return Math.abs(flow) > scale * MAX_FLOW_SHARE_OF_VALUE;
}

/** Chain-linked TWR. Cash flows on date t are assumed to land at the end of the subperiod ending t. */
export function computeTimeWeightedReturnPct(
  values: readonly PortfolioValuePoint[],
  flows: readonly ExternalCashFlow[],
): number | null {
  if (values.length < 2) return null;
  const flowByDate = sumFlowsByDate(flows);
  let growth = 1;
  let linked = false;
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1]!;
    const cur = values[i]!;
    if (!(prev.value > 0) || !Number.isFinite(cur.value)) continue;
    const rawCf = flowsBetween(flowByDate, prev.date, cur.date);
    const cf = twrSubperiodUnsafe(prev.value, cur.value, rawCf) ? 0 : rawCf;
    if (!(prev.value > MIN_TWR_START_VALUE)) continue;
    const r = (cur.value - cf) / prev.value - 1;
    if (!Number.isFinite(r) || 1 + r <= 0) continue;
    growth *= 1 + r;
    linked = true;
  }
  if (!linked || !Number.isFinite(growth) || growth <= 0) return null;
  const pct = (growth - 1) * 100;
  return Number.isFinite(pct) && Math.abs(pct) < 1_000_000 ? pct : null;
}

/** Indexed cash-flow-adjusted portfolio percent path, starting at 0. */
export function cashFlowAdjustedPortfolioPct(
  values: readonly PortfolioValuePoint[],
  flows: readonly ExternalCashFlow[],
): number[] {
  if (values.length === 0) return [];
  const flowByDate = sumFlowsByDate(flows);
  const out: number[] = [0];
  let growth = 1;
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1]!;
    const cur = values[i]!;
    if (prev.value > 0 && Number.isFinite(cur.value)) {
      const rawCf = flowsBetween(flowByDate, prev.date, cur.date);
      const cf = twrSubperiodUnsafe(prev.value, cur.value, rawCf) ? 0 : rawCf;
      if (prev.value > MIN_TWR_START_VALUE) {
        const r = (cur.value - cf) / prev.value - 1;
        if (Number.isFinite(r) && 1 + r > 0) growth *= 1 + r;
      }
    }
    out.push((growth - 1) * 100);
  }
  return out;
}

/**
 * Money-weighted return (XIRR), annualized, as a percent.
 * Investor sign: start value and deposits are negative; withdrawals and ending value are positive.
 */
export function computeMoneyWeightedReturnPct(
  values: readonly PortfolioValuePoint[],
  flows: readonly ExternalCashFlow[],
): number | null {
  if (values.length < 2) return null;
  const start = values[0]!;
  const end = values[values.length - 1]!;
  if (!(start.value > 0) || !Number.isFinite(end.value)) return null;

  const cfs: Array<{ date: string; amount: number }> = [{ date: start.date, amount: -start.value }];
  for (const flow of flows) {
    if (flow.date <= start.date || flow.date > end.date) continue;
    if (!Number.isFinite(flow.amount) || flow.amount === 0) continue;
    cfs.push({ date: flow.date, amount: -flow.amount });
  }
  cfs.push({ date: end.date, amount: end.value });
  const rate = xirr(cfs);
  return rate == null ? null : rate * 100;
}

export function xirr(cashflows: ReadonlyArray<{ date: string; amount: number }>): number | null {
  if (cashflows.length < 2) return null;
  const t0 = cashflows[0]!.date;
  const npv = (rate: number) => {
    let sum = 0;
    for (const cf of cashflows) {
      const years = daysBetween(t0, cf.date) / 365;
      sum += cf.amount / Math.pow(1 + rate, years);
    }
    return sum;
  };
  const dNpv = (rate: number) => {
    let sum = 0;
    for (const cf of cashflows) {
      const years = daysBetween(t0, cf.date) / 365;
      if (years === 0) continue;
      sum += (-years * cf.amount) / Math.pow(1 + rate, years + 1);
    }
    return sum;
  };

  let rate = 0.1;
  for (let i = 0; i < 50; i++) {
    const f = npv(rate);
    const df = dNpv(rate);
    if (!Number.isFinite(f) || !Number.isFinite(df) || Math.abs(df) < 1e-12) break;
    const next = rate - f / df;
    if (!Number.isFinite(next) || next <= -0.999999) break;
    if (Math.abs(next - rate) < 1e-10) return next;
    rate = next;
  }

  let lo = -0.99;
  let hi = 10;
  let fLo = npv(lo);
  let fHi = npv(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi) || fLo * fHi > 0) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < 1e-8) return mid;
    if (fLo * fMid <= 0) {
      hi = mid;
      fHi = fMid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return (lo + hi) / 2;
}

function sumFlowsByDate(flows: readonly ExternalCashFlow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of flows) {
    if (!Number.isFinite(f.amount) || f.amount === 0) continue;
    m.set(f.date, (m.get(f.date) ?? 0) + f.amount);
  }
  return m;
}

function flowsBetween(flowByDate: Map<string, number>, afterExclusive: string, throughInclusive: string): number {
  let sum = 0;
  for (const [date, amount] of flowByDate) {
    if (date > afterExclusive && date <= throughInclusive) sum += amount;
  }
  return sum;
}

/** Drop flows that would make a nearby portfolio sub-period unsafe to compound. */
export function sanitizeExternalCashFlows(
  values: readonly PortfolioValuePoint[],
  flows: readonly ExternalCashFlow[],
): ExternalCashFlow[] {
  if (values.length === 0) return [];
  return flows.filter((flow) => {
    if (!Number.isFinite(flow.amount)) return false;
    let nearest = values[0]!;
    for (const point of values) {
      if (point.date <= flow.date) nearest = point;
    }
    return !twrSubperiodUnsafe(nearest.value, nearest.value, flow.amount);
  });
}

export function computeCashFlowAdjustedReturns(
  values: readonly PortfolioValuePoint[],
  flows: readonly ExternalCashFlow[],
  historyPresent: boolean,
): CashFlowAdjustedReturns {
  const adjustedPortfolioPct = cashFlowAdjustedPortfolioPct(values, historyPresent ? flows : []);
  if (!historyPresent) {
    return { twrPct: null, mwrPct: null, cashFlowHistoryPresent: false, adjustedPortfolioPct };
  }
  return {
    twrPct: computeTimeWeightedReturnPct(values, flows),
    mwrPct: computeMoneyWeightedReturnPct(values, flows),
    cashFlowHistoryPresent: true,
    adjustedPortfolioPct,
  };
}
