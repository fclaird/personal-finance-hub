import { clamp, smaFinite, type Num } from "@/lib/charts/homily/math";
import { wilderRsi } from "@/lib/charts/homily/rsi";
import type { CyqSnapshot } from "@/lib/charts/homily/cyq";

export type McdxRsiPoint = {
  banker: Num;
  hotMoney: Num;
  retailer: number;
};

export type McdxCyqPoint = {
  pchips: Num;
  lchips: Num;
  fchips: Num;
  pchipsMa: Num;
  lchipsMa: Num;
  fchipsMa: Num;
};

/** Dual-RSI MCDX proxy. Banker and Hot Money sit on a 0–100 scale over a constant 100 Retailer wash. */
export function mcdxRsi(closes: readonly number[]): McdxRsiPoint[] {
  const rsi50 = wilderRsi(closes, 50);
  const rsi40 = wilderRsi(closes, 40);
  return closes.map((_, i) => {
    const a = rsi50[i];
    const b = rsi40[i];
    return {
      banker: a == null ? null : clamp(1.5 * (a - 50), 0, 20) * 5,
      hotMoney: b == null ? null : clamp(0.7 * (b - 30), 0, 20) * 5,
      retailer: 100,
    };
  });
}

/** CYQ-backed 六彩神龙 chips. The three shares sum to 100 when the snapshot is ready. */
export function mcdxFromCyq(snapshots: readonly (CyqSnapshot | null)[]): McdxCyqPoint[] {
  const pchips: Num[] = snapshots.map((snap) => (snap ? snap.winner(0.9 * snap.close) * 100 : null));
  const lchips: Num[] = snapshots.map((snap) => (snap ? 100 - snap.winner(1.1 * snap.close) * 100 : null));
  const fchips: Num[] = snapshots.map((snap) =>
    snap ? (snap.winner(1.1 * snap.close) - snap.winner(0.9 * snap.close)) * 100 : null,
  );
  const pchipsMa = smaFinite(pchips, 8);
  const lchipsMa = smaFinite(lchips, 8);
  const fchipsMa = smaFinite(fchips, 8);
  return snapshots.map((_, i) => ({
    pchips: pchips[i] ?? null,
    lchips: lchips[i] ?? null,
    fchips: fchips[i] ?? null,
    pchipsMa: pchipsMa[i] ?? null,
    lchipsMa: lchipsMa[i] ?? null,
    fchipsMa: fchipsMa[i] ?? null,
  }));
}
