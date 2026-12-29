import { nyYmd } from "@/lib/market/usEquitySession";
import type { PhoneBookRow, PhoneLine, PhonePosture, PhoneQuote, PhoneSnapshot } from "@/lib/phoneCharts/protocol";

import { vsAvgCostPct } from "./briefView";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function formatExpiryMd(expiration: string | null | undefined): string {
  if (!expiration || !DATE_RE.test(expiration)) return "";
  const month = Number(expiration.slice(5, 7));
  const day = Number(expiration.slice(8, 10));
  if (!month || !day) return "";
  return `${month}/${day}`;
}

export function formatSharePct(share: number | null | undefined): string {
  if (share == null || !Number.isFinite(share) || share < 0) return "—";
  const pct = share * 100;
  if (pct >= 10) return `${Math.round(pct)}%`;
  if (pct >= 1) return `${pct.toFixed(1)}%`;
  return `${pct.toFixed(1)}%`;
}

export function formatPosturePct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(value >= 10 ? 0 : 1)}%`;
}

export function optionDte(expiration: string | null | undefined, now: Date): number | null {
  if (!expiration || !DATE_RE.test(expiration)) return null;
  const today = nyYmd(now);
  const start = Date.parse(`${today}T00:00:00.000Z`);
  const end = Date.parse(`${expiration}T00:00:00.000Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.round((end - start) / 86_400_000);
}

export function optionIsItm(line: Pick<PhoneLine, "price" | "right">, spot: number | null | undefined): boolean {
  if (spot == null || !Number.isFinite(spot) || !(line.price > 0)) return false;
  return line.right === "C" ? spot > line.price : spot < line.price;
}

export function quoteSpot(quote: PhoneQuote | undefined): number | null {
  const mark = quote?.mark ?? quote?.last ?? quote?.close ?? null;
  return mark != null && Number.isFinite(mark) ? mark : null;
}

export function phoneStrikeLabel(line: PhoneLine): string {
  const side = line.side === "short" ? "S" : "L";
  const strike = Number.isInteger(line.price) ? String(line.price) : String(line.price);
  const expiry = formatExpiryMd(line.expiration);
  return expiry ? `${side}${line.right} ${strike} ${expiry}` : `${side}${line.right} ${strike}`;
}

export type ExpiringOption = {
  symbol: string;
  line: PhoneLine;
  dte: number;
  itm: boolean;
};

/** Short and long options expiring within 14 days, soonest first. */
export function expiringBookOptions(snapshot: PhoneSnapshot | null, now: Date, withinDays = 14): ExpiringOption[] {
  if (!snapshot) return [];
  const out: ExpiringOption[] = [];
  for (const row of snapshot.book) {
    const spot = quoteSpot(snapshot.quotes?.[row.symbol]);
    for (const line of row.lines) {
      const dte = optionDte(line.expiration, now);
      if (dte == null || dte < 0 || dte > withinDays) continue;
      out.push({ symbol: row.symbol, line, dte, itm: optionIsItm(line, spot) });
    }
  }
  return out.sort((a, b) => a.dte - b.dte || a.symbol.localeCompare(b.symbol) || a.line.price - b.line.price);
}

export function bookRiskMarker(row: PhoneBookRow, quote: PhoneQuote | undefined, now: Date): string | null {
  const spot = quoteSpot(quote);
  let nearest: { dte: number; itm: boolean; short: boolean } | null = null;
  for (const line of row.lines) {
    const dte = optionDte(line.expiration, now);
    if (dte == null || dte < 0) continue;
    const itm = optionIsItm(line, spot);
    const short = line.side === "short";
    if (
      !nearest ||
      dte < nearest.dte ||
      (dte === nearest.dte && short && !nearest.short) ||
      (dte === nearest.dte && itm && !nearest.itm)
    ) {
      nearest = { dte, itm, short };
    }
  }
  if (!nearest) return null;
  const bits = [`${nearest.dte}d`];
  if (nearest.itm) bits.push("ITM");
  if (nearest.short && nearest.itm) bits.push("assign");
  return bits.join(" · ");
}

export function bookRowVsCost(row: PhoneBookRow, quote: PhoneQuote | undefined): number | null {
  return vsAvgCostPct(quoteSpot(quote), row.cost?.price);
}

export function postureMixRows(posture: PhonePosture): Array<{ label: string; pct: number }> {
  const rows = [
    { label: "Equities", pct: posture.equitiesPct },
    { label: "Cash", pct: posture.cashPct },
    { label: "Retirement", pct: posture.retirementPct },
    { label: "529", pct: posture.plan529Pct },
  ];
  if (posture.realEstatePct != null) rows.push({ label: "Real estate", pct: posture.realEstatePct });
  return rows;
}
