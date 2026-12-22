import { bbeRibbon, gcandColors, kdj, type BbeRibbonPoint, type GcandColor, type KdjPoint } from "@/lib/charts/homily/bbe";
import { cyqAt, cyqSeries, type CyqSnapshot } from "@/lib/charts/homily/cyq";
import { hvnRays, type HvnRay } from "@/lib/charts/homily/hvn";
import { macd, type MacdPoint } from "@/lib/charts/homily/macd";
import { mcdxFromCyq, mcdxRsi, type McdxCyqPoint, type McdxRsiPoint } from "@/lib/charts/homily/mcdx";
import { tripleRsi, type TripleRsi } from "@/lib/charts/homily/rsi";
import { squeezeZones, type SqueezeZone } from "@/lib/charts/homily/squeeze";
import { trendExpert, type TrendExpert } from "@/lib/charts/homily/te";
import type { ChartCandle } from "@/lib/charts/types";

export type HomilyMcdxMode = "rsi" | "cyq";

export type HomilyComputeFlags = {
  macd: boolean;
  rsi: boolean;
  mcdx: boolean;
  te: boolean;
  bbe: boolean;
  gcand: boolean;
  cyq: boolean;
  hvn: boolean;
  squeeze: boolean;
  mcdxMode: HomilyMcdxMode;
};

export type HomilySuite = {
  macd: MacdPoint[] | null;
  rsi: TripleRsi | null;
  mcdxRsi: McdxRsiPoint[] | null;
  mcdxCyq: McdxCyqPoint[] | null;
  te: TrendExpert | null;
  ribbon: BbeRibbonPoint[] | null;
  kdj: KdjPoint[] | null;
  gcand: Array<GcandColor | null> | null;
  cyq: CyqSnapshot | null;
  hvn: HvnRay[];
  squeeze: SqueezeZone[];
};

function asCyqBars(candles: readonly ChartCandle[]) {
  return candles.map((bar) => ({
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  }));
}

/** Compute only the Homily pieces the chart currently needs. */
export function computeHomilySuite(
  candles: readonly ChartCandle[],
  flags: HomilyComputeFlags,
  floatShares: number | null,
): HomilySuite {
  const closes = candles.map((bar) => bar.close);
  const needCyq = flags.cyq || flags.hvn || (flags.mcdx && flags.mcdxMode === "cyq");
  const cyqBars = needCyq ? asCyqBars(candles) : null;
  const snapshots = cyqBars && flags.mcdx && flags.mcdxMode === "cyq" ? cyqSeries(cyqBars, floatShares) : null;
  const lastCyq = cyqBars && (flags.cyq || flags.hvn) ? cyqAt(cyqBars, cyqBars.length - 1, floatShares) : snapshots?.[snapshots.length - 1] ?? null;
  return {
    macd: flags.macd ? macd(closes) : null,
    rsi: flags.rsi ? tripleRsi(closes) : null,
    mcdxRsi: flags.mcdx && flags.mcdxMode === "rsi" ? mcdxRsi(closes) : null,
    mcdxCyq: snapshots ? mcdxFromCyq(snapshots) : null,
    te: flags.te ? trendExpert(candles) : null,
    ribbon: flags.bbe ? bbeRibbon(candles) : null,
    kdj: flags.gcand ? kdj(candles) : null,
    gcand: flags.gcand ? gcandColors(candles) : null,
    cyq: flags.cyq || flags.hvn ? lastCyq : null,
    hvn: flags.hvn ? hvnRays(lastCyq) : [],
    squeeze: flags.squeeze ? squeezeZones(candles) : [],
  };
}
