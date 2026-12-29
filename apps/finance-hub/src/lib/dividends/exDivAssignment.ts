export type ShortCallAssignmentInput = {
  symbol: string;
  underlying: string;
  quantity: number;
  strike: number | null;
  spot: number | null;
  mark: number | null;
  expiration: string | null;
  nextExDate: string | null;
  dividendPerShare: number | null;
};

export type ExDivAssignmentWarning = {
  symbol: string;
  underlying: string;
  expiration: string | null;
  nextExDate: string;
  intrinsic: number;
  extrinsic: number;
  dividendPerShare: number;
  itm: boolean;
};

/**
 * ITM short calls whose remaining extrinsic is below the upcoming cash dividend
 * are at elevated early-assignment risk into the ex-div date.
 */
export function exDivEarlyAssignmentWarning(input: ShortCallAssignmentInput): ExDivAssignmentWarning | null {
  if (!(input.quantity < 0)) return null;
  if (input.strike == null || input.spot == null || input.mark == null) return null;
  if (!input.nextExDate) return null;
  if (input.dividendPerShare == null || !(input.dividendPerShare > 0)) return null;
  const intrinsic = Math.max(0, input.spot - input.strike);
  if (!(intrinsic > 0)) return null;
  const extrinsic = input.mark - intrinsic;
  if (!(extrinsic < input.dividendPerShare)) return null;
  return {
    symbol: input.symbol,
    underlying: input.underlying,
    expiration: input.expiration,
    nextExDate: input.nextExDate,
    intrinsic,
    extrinsic,
    dividendPerShare: input.dividendPerShare,
    itm: true,
  };
}
