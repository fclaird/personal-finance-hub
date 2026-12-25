import { changeTone, type ChangeTone } from "@/lib/charts/symbolList";
import type { PhoneBookRow, PhonePerfPeriod, PhonePerfPoint, PhoneQuote, PhoneSnapshot } from "@/lib/phoneCharts/protocol";
import { PHONE_PERF_PERIODS } from "@/lib/phoneCharts/protocol";

export { PHONE_PERF_PERIODS };
export type { PhonePerfPeriod };

export type BookMover = {
  symbol: string;
  bucket: PhoneBookRow["bucket"];
  changePct: number | null;
  tone: ChangeTone;
};

export type PerfChartGeom = {
  width: number;
  height: number;
  padX: number;
  padY: number;
  min: number;
  max: number;
  zeroY: number;
  line: string;
  area: string;
  spy: string | null;
  endX: number;
  endY: number;
  minLabel: string;
  maxLabel: string;
  endLabel: string;
};

export function formatPerfPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function perfAlpha(portfolioPct: number | null | undefined, spyPct: number | null | undefined): number | null {
  if (portfolioPct == null || spyPct == null) return null;
  if (!Number.isFinite(portfolioPct) || !Number.isFinite(spyPct)) return null;
  return portfolioPct - spyPct;
}

export function formatAlpha(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)} vs SPY`;
}

function quoteDayPct(quote: PhoneQuote | undefined): number | null {
  if (!quote) return null;
  if (quote.changePercent != null && Number.isFinite(quote.changePercent)) return quote.changePercent * 100;
  const mark = quote.mark ?? quote.last;
  if (mark != null && quote.close != null && quote.close !== 0) return ((mark / quote.close) - 1) * 100;
  return null;
}

/** Largest absolute day move first. Ties keep book order. */
export function sortBookMovers(book: readonly PhoneBookRow[], quotes: PhoneSnapshot["quotes"]): BookMover[] {
  return book
    .map((row, index) => {
      const changePct = quoteDayPct(quotes?.[row.symbol]);
      return {
        symbol: row.symbol,
        bucket: row.bucket,
        changePct,
        tone: changeTone(changePct),
        index,
        abs: changePct == null ? -1 : Math.abs(changePct),
      };
    })
    .sort((a, b) => b.abs - a.abs || a.index - b.index)
    .map(({ symbol, bucket, changePct, tone }) => ({ symbol, bucket, changePct, tone }));
}

function finitePoints(points: readonly PhonePerfPoint[]): PhonePerfPoint[] {
  return points.filter((point) => Number.isFinite(point.pct));
}

export function perfRange(points: readonly PhonePerfPoint[]): { min: number; max: number } {
  const clean = finitePoints(points);
  let min = 0;
  let max = 0;
  for (const point of clean) {
    min = Math.min(min, point.pct);
    max = Math.max(max, point.pct);
    if (point.spyPct != null && Number.isFinite(point.spyPct)) {
      min = Math.min(min, point.spyPct);
      max = Math.max(max, point.spyPct);
    }
  }
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const pad = (max - min) * 0.08;
  return { min: min - pad, max: max + pad };
}

function xAt(index: number, count: number, width: number, padX: number): number {
  if (count <= 1) return width / 2;
  return padX + (index * (width - padX * 2)) / (count - 1);
}

function yAt(value: number, min: number, max: number, height: number, padY: number): number {
  const span = max - min || 1;
  return padY + ((max - value) / span) * (height - padY * 2);
}

function linePath(values: Array<number | null>, width: number, height: number, padX: number, padY: number, min: number, max: number): string {
  const parts: string[] = [];
  values.forEach((value, index) => {
    if (value == null || !Number.isFinite(value)) return;
    const cmd = parts.length === 0 ? "M" : "L";
    parts.push(`${cmd}${xAt(index, values.length, width, padX).toFixed(2)} ${yAt(value, min, max, height, padY).toFixed(2)}`);
  });
  return parts.join(" ");
}

/** Responsive SVG paths for the indexed portfolio curve. */
export function perfSvgPaths(
  points: readonly PhonePerfPoint[],
  width = 320,
  height = 168,
): PerfChartGeom | null {
  const clean = finitePoints(points);
  if (clean.length === 0) return null;
  const padX = 8;
  const padY = 14;
  const { min, max } = perfRange(clean);
  const line = linePath(
    clean.map((point) => point.pct),
    width,
    height,
    padX,
    padY,
    min,
    max,
  );
  const spyValues = clean.map((point) => (point.spyPct != null && Number.isFinite(point.spyPct) ? point.spyPct : null));
  const spy = spyValues.some((value) => value != null)
    ? linePath(spyValues, width, height, padX, padY, min, max)
    : null;
  const firstX = xAt(0, clean.length, width, padX);
  const lastX = xAt(clean.length - 1, clean.length, width, padX);
  const zeroY = yAt(0, min, max, height, padY);
  const last = clean[clean.length - 1]!;
  const baseY = height - padY;
  const area = `${line} L${lastX.toFixed(2)} ${baseY.toFixed(2)} L${firstX.toFixed(2)} ${baseY.toFixed(2)} Z`;
  const rawMin = Math.min(...clean.map((point) => point.pct));
  const rawMax = Math.max(...clean.map((point) => point.pct));
  return {
    width,
    height,
    padX,
    padY,
    min,
    max,
    zeroY,
    line,
    area,
    spy,
    endX: lastX,
    endY: yAt(last.pct, min, max, height, padY),
    minLabel: formatPerfPct(rawMin),
    maxLabel: formatPerfPct(rawMax),
    endLabel: formatPerfPct(last.pct),
  };
}

export function relativeNewsTime(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const delta = Math.max(0, nowMs - then);
  const minutes = Math.round(delta / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days}d`;
}

export function week52Position(price: number | null, low: number | null, high: number | null): number | null {
  if (price == null || low == null || high == null) return null;
  if (!(high > low) || !Number.isFinite(price)) return null;
  return Math.min(1, Math.max(0, (price - low) / (high - low)));
}

export function vsAvgCostPct(price: number | null, cost: number | null | undefined): number | null {
  if (price == null || cost == null || !(cost > 0) || !Number.isFinite(price)) return null;
  return (Math.round(((price / cost) - 1) * 10000) / 10000) * 100;
}

export function clipBlurb(text: string | null | undefined, sentences = 4): { short: string; long: boolean } {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return { short: "", long: false };
  const parts = (clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [clean]).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= sentences) return { short: clean, long: false };
  return { short: parts.slice(0, sentences).join(" "), long: true };
}

export function formatMarketCap(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return "—";
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value.toFixed(0);
}

export function formatForwardPe(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toFixed(1);
}
