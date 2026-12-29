import { bucketFromAccount, type AccountBucket } from "@/lib/accountBuckets";

/** Taxable joint brokerage vs tax-sheltered IRAs and 529s. */
export type TaxBucket = "taxable" | "tax_sheltered";

export function taxBucketFromAccount(
  name: string,
  nickname: string | null | undefined,
  explicitBucket?: string | null,
): TaxBucket {
  const bucket: AccountBucket = bucketFromAccount(name, nickname ?? null, explicitBucket);
  return bucket === "brokerage" ? "taxable" : "tax_sheltered";
}

export function taxBucketLabel(bucket: TaxBucket): string {
  return bucket === "taxable" ? "Taxable (joint)" : "Tax-sheltered (IRA / 529)";
}
