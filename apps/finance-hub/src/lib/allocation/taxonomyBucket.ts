export type TaxonomyCategory = "sector" | "marketCap" | "revenueGeo";

export type TaxonomyRow = {
  sector: string | null;
  industry: string | null;
  marketCap: number | null;
  revenueGeoBucket: string | null;
  source: string | null;
  updatedAt: string;
};

/** Missing taxonomy is labeled Unclassified. Demo fallbacks are not applied. */
export function taxonomyBucket(
  map: Map<string, TaxonomyRow>,
  sym: string,
  category: TaxonomyCategory,
  normalizeSector: (raw: string | null | undefined) => string = (raw) => (raw ?? "").trim() || "Unclassified",
): string {
  const s = (sym ?? "").trim().toUpperCase();
  if (category === "marketCap") {
    const cap = map.get(s)?.marketCap;
    return cap != null && Number.isFinite(cap) ? s : "Unclassified";
  }
  const row = map.get(s);
  if (!row) return "Unclassified";
  if (category === "sector") {
    const label = normalizeSector(row.sector);
    return label && label !== "Unknown" ? label : "Unclassified";
  }
  const geo = (row.revenueGeoBucket ?? "").trim();
  return geo || "Unclassified";
}
