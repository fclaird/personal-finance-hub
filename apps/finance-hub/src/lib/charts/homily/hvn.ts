import type { CyqSnapshot } from "@/lib/charts/homily/cyq";

export type HvnRay = {
  price: number;
  chips: number;
};

/** Top CYQ peaks, strongest first. These become the blue horizontal momentum rays. */
export function hvnRays(snapshot: CyqSnapshot | null, limit = 4): HvnRay[] {
  if (!snapshot || snapshot.bins.length < 3) return [];
  const peaks: HvnRay[] = [];
  for (let i = 1; i < snapshot.bins.length - 1; i++) {
    const prev = snapshot.bins[i - 1]!.chips;
    const cur = snapshot.bins[i]!.chips;
    const next = snapshot.bins[i + 1]!.chips;
    if (cur > prev && cur >= next && cur > 0) {
      peaks.push({ price: snapshot.bins[i]!.price, chips: cur });
    }
  }
  peaks.sort((a, b) => b.chips - a.chips);
  const max = peaks[0]?.chips ?? 0;
  return peaks.filter((peak) => peak.chips >= max * 0.18).slice(0, Math.max(1, limit));
}
