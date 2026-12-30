export type AccountBucket = "brokerage" | "retirement" | "529";

/** Bucket keys used in allocation / exposure analytics (excludes combined net). */
export type AnalyticsBucketKey = "brokerage" | "retirement" | "529";

const IRA_WORD_RE = /(?:^|[^A-Za-z0-9])IRA(?:[^A-Za-z0-9]|$)/i;
const RETIREMENT_RE = /(?:^|[^A-Za-z0-9])(401\s*k|403\s*b|457|roth|sep|pension|retire)(?:[^A-Za-z0-9]|$)/i;
const PLAN_529_RE = /(?:^|[^A-Za-z0-9])529(?:[^A-Za-z0-9]|$)/i;

export function bucketFromDisplayName(displayName: string): AccountBucket {
  const s = (displayName ?? "").trim();
  if (PLAN_529_RE.test(s)) return "529";
  if (IRA_WORD_RE.test(s) || RETIREMENT_RE.test(s)) return "retirement";
  return "brokerage";
}

/**
 * Nickname / name IRA, Roth, SEP, and 529 labels win over the Schwab default
 * `brokerage` bucket, which is written for every synced account.
 */
export function bucketFromAccount(
  name: string,
  nickname: string | null,
  explicitBucket?: string | null,
): AccountBucket {
  const inferred = bucketFromDisplayName((nickname ?? "").trim() || (name ?? "").trim());
  if (inferred !== "brokerage") return inferred;
  const b = (explicitBucket ?? "").trim().toLowerCase();
  if (b === "529" || b === "retirement" || b === "brokerage") return b;
  return inferred;
}

export function isValidAccountBucket(v: unknown): v is AccountBucket {
  return v === "brokerage" || v === "retirement" || v === "529";
}

export function accountBucketLabel(bucket: AccountBucket): string {
  if (bucket === "529") return "529";
  if (bucket === "retirement") return "Retirement";
  return "Brokerage";
}
