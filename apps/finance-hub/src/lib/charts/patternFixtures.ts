import type { ChartCandle } from "@/lib/charts/types";

function isoDay(day: number): string {
  return new Date(Date.UTC(2024, 0, 1 + day)).toISOString().slice(0, 10);
}

function candle(day: number, close: number, extra: Partial<ChartCandle> = {}): ChartCandle {
  const high = extra.high ?? close + 0.35;
  const low = extra.low ?? close - 0.35;
  return {
    time: extra.time ?? isoDay(day),
    open: extra.open ?? close,
    high: Math.max(high, close, extra.open ?? close),
    low: Math.min(low, close, extra.open ?? close),
    close,
    volume: extra.volume ?? 1_000_000,
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function seriesFromCloses(closes: number[], volumeAt: (i: number) => number, wick = 0.4): ChartCandle[] {
  return closes.map((close, i) =>
    candle(i, close, {
      high: close + wick,
      low: close - wick,
      volume: volumeAt(i),
    }),
  );
}

/** Smooth U-shaped cup, shallow handle, handle volume dry-up. */
export function cupHandleFixture(
  opts: { breakout?: boolean; weekly?: boolean; depth?: number; handlePull?: number; bounces?: boolean } = {},
): ChartCandle[] {
  const closes: number[] = [];
  const volumes: number[] = [];
  const push = (close: number, volume: number) => {
    closes.push(close);
    volumes.push(volume);
  };

  const warmup = opts.weekly ? 16 : 40;
  for (let i = 0; i < warmup; i++) push(86 + Math.sin(i / 3) * 0.4, 1_100_000);

  const rise = opts.weekly ? 4 : 10;
  for (let i = 1; i <= rise; i++) push(lerp(86, 100, i / rise), 1_250_000);

  const cupLen = opts.weekly ? 12 : 48;
  const depth = opts.depth ?? 22;
  for (let i = 1; i <= cupLen; i++) {
    const t = i / cupLen;
    let price = 100 - depth * Math.sin(Math.PI * t);
    if (opts.bounces) {
      if (t > 0.18 && t < 0.32) price += 6.5 * Math.sin(((t - 0.18) / 0.14) * Math.PI);
      if (t > 0.62 && t < 0.76) price -= 5.5 * Math.sin(((t - 0.62) / 0.14) * Math.PI);
    }
    push(price, t < 0.55 ? 1_350_000 : 1_050_000);
  }

  const handleLen = opts.weekly ? 3 : 8;
  const handleLow = 100 - (opts.handlePull ?? 7.8);
  for (let i = 1; i <= handleLen; i++) {
    const t = i / handleLen;
    const price = t < 0.6 ? lerp(99.4, handleLow, t / 0.6) : lerp(handleLow, 96.4, (t - 0.6) / 0.4);
    push(price, 620_000);
  }

  if (opts.breakout) {
    push(101.6, 1_800_000);
    push(103.2, 1_700_000);
  } else {
    push(97.1, 700_000);
    push(97.6, 710_000);
  }

  return seriesFromCloses(closes, (i) => volumes[i]!, opts.weekly ? 0.55 : 0.4);
}

export function headShouldersFixture(
  opts: { inverse?: boolean; sloped?: boolean; breakout?: boolean; weekly?: boolean; loose?: boolean } = {},
): ChartCandle[] {
  const inverse = Boolean(opts.inverse);
  const closes: number[] = [];
  const volumes: number[] = [];
  const push = (close: number, volume: number) => {
    closes.push(close);
    volumes.push(volume);
  };
  const base = 100;
  const warmup = opts.weekly ? 14 : 36;
  for (let i = 0; i < warmup; i++) push(base + Math.sin(i / 4) * 0.3, 1_050_000);

  const shoulder = inverse ? 90 : 110;
  const head = inverse ? 80 : 120;
  const neck1 = 100;
  const neck2 = opts.loose ? (inverse ? 108.8 : 91.0) : opts.sloped ? (inverse ? 102.4 : 97.6) : neck1;
  const shoulder2 = opts.loose ? (inverse ? 97.2 : 101.2) : inverse ? 90.4 : 109.6;

  const ramp = (from: number, to: number, n: number, volume: number) => {
    for (let i = 1; i <= n; i++) push(lerp(from, to, i / n), volume);
  };

  const leg = opts.weekly ? 4 : 12;
  ramp(base, shoulder, leg, 1_200_000);
  ramp(shoulder, neck1, leg, 1_150_000);
  ramp(neck1, head, leg + 2, 1_300_000);
  ramp(head, neck2, leg + 2, 1_100_000);
  ramp(neck2, shoulder2, leg, 720_000);

  if (opts.breakout) {
    const target = inverse ? neck2 + 4 : neck2 - 4;
    ramp(shoulder2, target, opts.weekly ? 3 : 6, 1_750_000);
  } else {
    const hold = inverse ? shoulder2 + 3.2 : shoulder2 - 3.2;
    ramp(shoulder2, hold, opts.weekly ? 2 : 5, 700_000);
  }

  return seriesFromCloses(closes, (i) => volumes[i]!, opts.weekly ? 0.5 : 0.35);
}

export function doubleFixture(opts: { bottom?: boolean; breakout?: boolean; reached?: boolean; weekly?: boolean } = {}): ChartCandle[] {
  const bottom = Boolean(opts.bottom);
  const closes: number[] = [];
  const volumes: number[] = [];
  const push = (close: number, volume: number) => {
    closes.push(close);
    volumes.push(volume);
  };
  const warmup = opts.weekly ? 14 : 36;
  const start = 100;
  for (let i = 0; i < warmup; i++) push(start + Math.sin(i / 3) * 0.25, 1_000_000);

  const peak = bottom ? 88 : 112;
  const neck = 100;
  const peak2 = bottom ? 88.3 : 111.7;
  const leg = opts.weekly ? 5 : 16;
  const ramp = (from: number, to: number, n: number, volume: number) => {
    for (let i = 1; i <= n; i++) push(lerp(from, to, i / n), volume);
  };
  ramp(start, peak, leg, 1_250_000);
  ramp(peak, neck, leg, 1_150_000);
  ramp(neck, peak2, leg, 780_000);
  if (opts.reached) {
    const triggered = bottom ? neck + 3.5 : neck - 3.5;
    ramp(peak2, triggered, opts.weekly ? 3 : 7, 1_700_000);
    ramp(triggered, bottom ? 114.5 : 85.5, opts.weekly ? 3 : 8, 1_650_000);
  } else if (opts.breakout) {
    ramp(peak2, bottom ? neck + 3.5 : neck - 3.5, opts.weekly ? 3 : 7, 1_700_000);
  } else {
    ramp(peak2, bottom ? peak2 + 2.2 : peak2 - 2.2, opts.weekly ? 2 : 5, 700_000);
  }
  return seriesFromCloses(closes, (i) => volumes[i]!, opts.weekly ? 0.5 : 0.35);
}

export function patternFixtureCandles(name: string | null): ChartCandle[] | null {
  if (name === "cup") return cupHandleFixture();
  if (name === "cup-breakout") return cupHandleFixture({ breakout: true });
  if (name === "hs") return headShouldersFixture();
  if (name === "ihs") return headShouldersFixture({ inverse: true });
  if (name === "double-top") return doubleFixture();
  if (name === "double-bottom") return doubleFixture({ bottom: true });
  return null;
}
