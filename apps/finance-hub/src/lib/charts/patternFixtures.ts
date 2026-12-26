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

  const handleLen = opts.weekly ? 4 : 8;
  const handleLow = 100 - (opts.handlePull ?? 7.8);
  for (let i = 1; i <= handleLen; i++) {
    const t = i / handleLen;
    const dipUntil = opts.weekly ? 0.75 : 0.6;
    const price = t <= dipUntil ? lerp(99.4, handleLow, t / dipUntil) : lerp(handleLow, 96.4, (t - dipUntil) / (1 - dipUntil));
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

function coilSeries(
  opts: {
    weekly?: boolean;
    kind: "ascending" | "descending" | "symmetrical";
    breakout?: boolean;
    reached?: boolean;
  },
): ChartCandle[] {
  const closes: number[] = [];
  const volumes: number[] = [];
  const push = (close: number, volume: number) => {
    closes.push(close);
    volumes.push(volume);
  };
  const warmup = opts.weekly ? 18 : 42;
  for (let i = 0; i < warmup; i++) push(100 + Math.sin(i / 3) * 0.25, 1_150_000);

  const swing = opts.weekly ? 5 : 12;
  const ramp = (from: number, to: number, n: number, volume: number) => {
    for (let i = 1; i <= n; i++) push(lerp(from, to, i / n), volume);
  };

  if (opts.kind === "ascending") {
    ramp(100, 120, swing, 1_300_000);
    ramp(120, 100.4, swing, 1_200_000);
    ramp(100.4, 120.2, swing, 1_150_000);
    ramp(120.2, 107.2, swing, 780_000);
    ramp(107.2, 119.8, swing, 720_000);
    ramp(119.8, 113.4, Math.max(3, Math.round(swing * 0.7)), 640_000);
    if (opts.weekly) {
      ramp(113.4, 119.6, 3, 700_000);
      ramp(119.6, 115.2, 3, 640_000);
    }
    if (opts.reached) {
      ramp(113.4, 122.4, opts.weekly ? 2 : 5, 1_750_000);
      ramp(122.4, 148.5, opts.weekly ? 3 : 8, 1_650_000);
    } else if (opts.breakout) {
      ramp(113.4, 122.6, opts.weekly ? 2 : 5, 1_800_000);
    } else {
      ramp(113.4, 116.2, opts.weekly ? 2 : 4, 680_000);
    }
  } else if (opts.kind === "descending") {
    ramp(100, 80, swing, 1_300_000);
    ramp(80, 99.6, swing, 1_200_000);
    ramp(99.6, 80.2, swing, 1_150_000);
    ramp(80.2, 92.4, swing, 780_000);
    ramp(92.4, 80.3, swing, 720_000);
    ramp(80.3, 86.2, Math.max(3, Math.round(swing * 0.7)), 640_000);
    if (opts.reached) {
      ramp(86.2, 77.6, opts.weekly ? 2 : 5, 1_750_000);
      ramp(77.6, 58.5, opts.weekly ? 3 : 8, 1_650_000);
    } else if (opts.breakout) {
      ramp(86.2, 77.4, opts.weekly ? 2 : 5, 1_800_000);
    } else {
      ramp(86.2, 83.4, opts.weekly ? 2 : 4, 680_000);
    }
  } else {
    ramp(100, 122, swing, 1_300_000);
    ramp(122, 96, swing, 1_200_000);
    ramp(96, 116.5, swing, 1_050_000);
    ramp(116.5, 101.5, swing, 760_000);
    ramp(101.5, 112.2, Math.max(3, Math.round(swing * 0.8)), 700_000);
    ramp(112.2, 106.6, Math.max(3, Math.round(swing * 0.6)), 640_000);
    if (opts.reached) {
      ramp(106.6, 114.8, opts.weekly ? 2 : 5, 1_750_000);
      ramp(114.8, 136, opts.weekly ? 3 : 8, 1_650_000);
    } else if (opts.breakout) {
      ramp(106.6, 114.6, opts.weekly ? 2 : 5, 1_800_000);
    } else {
      ramp(106.6, 109.8, opts.weekly ? 2 : 4, 680_000);
    }
  }
  return seriesFromCloses(closes, (i) => volumes[i]!, opts.weekly ? 0.5 : 0.35);
}

export function triangleFixture(
  opts: {
    kind?: "ascending" | "descending" | "symmetrical";
    breakout?: boolean;
    reached?: boolean;
    weekly?: boolean;
  } = {},
): ChartCandle[] {
  return coilSeries({
    kind: opts.kind ?? "ascending",
    breakout: opts.breakout,
    reached: opts.reached,
    weekly: opts.weekly,
  });
}

export function flagFixture(
  opts: { bear?: boolean; breakout?: boolean; reached?: boolean; weekly?: boolean } = {},
): ChartCandle[] {
  const bear = Boolean(opts.bear);
  const closes: number[] = [];
  const volumes: number[] = [];
  const push = (close: number, volume: number) => {
    closes.push(close);
    volumes.push(volume);
  };
  const warmup = opts.weekly ? 18 : 52;
  const start = 100;
  for (let i = 0; i < warmup; i++) push(start + Math.sin(i / 3) * 0.2, 1_050_000);
  const ramp = (from: number, to: number, n: number, volume: number) => {
    for (let i = 1; i <= n; i++) push(lerp(from, to, i / n), volume);
  };
  const pole = opts.weekly ? 4 : 10;
  const flag = opts.weekly ? 4 : 12;
  if (!bear) {
    ramp(100, 124, pole, 1_450_000);
    ramp(124, 118.2, flag, 680_000);
    ramp(118.2, 121.4, Math.max(2, Math.round(flag * 0.45)), 640_000);
    if (opts.reached) {
      ramp(121.4, 126.2, opts.weekly ? 2 : 4, 1_800_000);
      ramp(126.2, 149, opts.weekly ? 3 : 8, 1_650_000);
    } else if (opts.breakout) {
      ramp(121.4, 126.4, opts.weekly ? 2 : 4, 1_850_000);
    } else {
      ramp(121.4, 120.2, opts.weekly ? 2 : 3, 660_000);
    }
  } else {
    ramp(100, 76, pole, 1_450_000);
    ramp(76, 81.6, flag, 680_000);
    ramp(81.6, 78.4, Math.max(2, Math.round(flag * 0.45)), 640_000);
    if (opts.reached) {
      ramp(78.4, 73.6, opts.weekly ? 2 : 4, 1_800_000);
      ramp(73.6, 51, opts.weekly ? 3 : 8, 1_650_000);
    } else if (opts.breakout) {
      ramp(78.4, 73.4, opts.weekly ? 2 : 4, 1_850_000);
    } else {
      ramp(78.4, 79.6, opts.weekly ? 2 : 3, 660_000);
    }
  }
  return seriesFromCloses(closes, (i) => volumes[i]!, opts.weekly ? 0.5 : 0.35);
}

export function flatBaseFixture(
  opts: { breakout?: boolean; breakdown?: boolean; reached?: boolean; weekly?: boolean } = {},
): ChartCandle[] {
  const closes: number[] = [];
  const volumes: number[] = [];
  const push = (close: number, volume: number) => {
    closes.push(close);
    volumes.push(volume);
  };
  const warmup = opts.weekly ? 16 : 42;
  for (let i = 0; i < warmup; i++) push(92 + Math.sin(i / 4) * 0.3, 1_250_000);
  const ramp = (from: number, to: number, n: number, volume: number) => {
    for (let i = 1; i <= n; i++) push(lerp(from, to, i / n), volume);
  };
  ramp(92, 108, opts.weekly ? 3 : 8, 1_350_000);
  const waves = opts.weekly ? 3 : 4;
  const leg = opts.weekly ? 2 : 8;
  for (let w = 0; w < waves; w++) {
    ramp(108, 96.4, leg, 720_000);
    ramp(96.4, 107.6, leg, 700_000);
  }
  if (opts.reached) {
    ramp(107.6, 110.4, opts.weekly ? 2 : 4, 1_800_000);
    ramp(110.4, 122, opts.weekly ? 3 : 8, 1_650_000);
  } else if (opts.breakdown) {
    ramp(107.6, 93.8, opts.weekly ? 2 : 5, 1_800_000);
  } else if (opts.breakout) {
    ramp(107.6, 111.2, opts.weekly ? 2 : 5, 1_850_000);
  } else {
    ramp(107.6, 104.2, opts.weekly ? 2 : 4, 680_000);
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
  if (name === "ascending-triangle") return triangleFixture();
  if (name === "descending-triangle") return triangleFixture({ kind: "descending" });
  if (name === "symmetrical-triangle") return triangleFixture({ kind: "symmetrical" });
  if (name === "bull-flag") return flagFixture();
  if (name === "bear-flag") return flagFixture({ bear: true });
  if (name === "flat-base") return flatBaseFixture();
  return null;
}
