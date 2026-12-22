import type Database from "better-sqlite3";

import { getDb } from "@/lib/db";
import { yieldEventLoop } from "@/lib/eventLoopDiag";
import { newId } from "@/lib/id";
import { isUsEquityRegularSessionOpen } from "@/lib/market/usEquitySession";
import { carryForwardGreeksFromPriorSnapshots, getLatestSchwabSnapshotIds } from "@/lib/schwab/greeksCarryForward";
import { optionMarketValueFromMark, resolveOptionContractMultiplier } from "@/lib/options/optionContractMultiplier";
import { pickSchwabQuotePrice, writeQuoteCloses, type QuoteCloseWrite } from "@/lib/schwab/schwabQuotesPersist";
import { numbersDiffer } from "@/lib/sqlite/valueEqual";
import { schwabMarketFetch } from "@/lib/schwab/client";
import { schwabQuoteObjectFromEntry } from "@/lib/schwab/quoteEntry";

type QuotePayload = Record<string, unknown>;

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function pickGreek(quote: Record<string, unknown>, key: string): number | null {
  return (
    asNumber(quote[key]) ??
    asNumber(quote[key.toLowerCase()]) ??
    asNumber(quote[key.toUpperCase()]) ??
    null
  );
}

function meaningfulGreek(v: number | null): boolean {
  return v != null && Number.isFinite(v) && Math.abs(v) > 1e-12;
}

function greeksPresentOnQuote(quote: Record<string, unknown>): boolean {
  return (
    meaningfulGreek(pickGreek(quote, "delta")) ||
    meaningfulGreek(pickGreek(quote, "gamma")) ||
    meaningfulGreek(pickGreek(quote, "theta")) ||
    meaningfulGreek(pickGreek(quote, "vega")) ||
    meaningfulGreek(pickGreek(quote, "volatility")) ||
    meaningfulGreek(pickGreek(quote, "iv"))
  );
}

/** After hours Schwab often omits greeks or sends delta 0; do not clobber last RTH values. */
export function shouldApplyGreeksFromSchwabQuote(
  quote: Record<string, unknown>,
  rthOpen = isUsEquityRegularSessionOpen(),
): boolean {
  if (rthOpen) return true;
  return greeksPresentOnQuote(quote);
}

export type SchwabGreeksRefreshResult = {
  ok: boolean;
  carryForwardApplied: number;
  /** Option symbols with a greek row upserted from Schwab quotes. */
  updated: number;
  /** Option symbols with a mark/last written to price_points for today. */
  pricesUpdated: number;
  message?: string;
  error?: string;
};

export type OptionGreekWrite = {
  position_id: string;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  iv: number | null;
};

function resolvedDelta(prev: number | null, incoming: number | null): number | null {
  if (incoming != null && Math.abs(incoming) > 1e-12) return incoming;
  if (incoming != null && prev == null) return incoming;
  return prev;
}

function greekRowDiffers(
  prev: { delta: number | null; gamma: number | null; theta: number | null; vega: number | null; iv: number | null },
  next: OptionGreekWrite,
): boolean {
  const delta = resolvedDelta(prev.delta, next.delta);
  const gamma = next.gamma ?? prev.gamma;
  const theta = next.theta ?? prev.theta;
  const vega = next.vega ?? prev.vega;
  const iv = next.iv ?? prev.iv;
  return (
    numbersDiffer(prev.delta, delta) ||
    numbersDiffer(prev.gamma, gamma) ||
    numbersDiffer(prev.theta, theta) ||
    numbersDiffer(prev.vega, vega) ||
    numbersDiffer(prev.iv, iv)
  );
}

/** Skip the upsert when the stored greeks already match. That used to bump updated_at every minute. */
export function writeOptionGreeks(
  db: Database.Database,
  rows: OptionGreekWrite[],
): { written: number; unchanged: number } {
  if (rows.length === 0) return { written: 0, unchanged: 0 };
  const read = db.prepare(
    `SELECT delta, gamma, theta, vega, iv FROM option_greeks WHERE position_id = ?`,
  );
  const upsert = db.prepare(`
    INSERT INTO option_greeks (id, position_id, delta, gamma, theta, vega, iv, updated_at)
    VALUES (@id, @position_id, @delta, @gamma, @theta, @vega, @iv, datetime('now'))
    ON CONFLICT(position_id) DO UPDATE SET
      delta = CASE
        WHEN excluded.delta IS NOT NULL AND ABS(excluded.delta) > 1e-12 THEN excluded.delta
        WHEN excluded.delta IS NOT NULL AND option_greeks.delta IS NULL THEN excluded.delta
        ELSE option_greeks.delta
      END,
      gamma = COALESCE(excluded.gamma, option_greeks.gamma),
      theta = COALESCE(excluded.theta, option_greeks.theta),
      vega = COALESCE(excluded.vega, option_greeks.vega),
      iv = COALESCE(excluded.iv, option_greeks.iv),
      updated_at = datetime('now')
  `);
  let written = 0;
  let unchanged = 0;
  const tx = db.transaction(() => {
    for (const row of rows) {
      const prev = read.get(row.position_id) as
        | { delta: number | null; gamma: number | null; theta: number | null; vega: number | null; iv: number | null }
        | undefined;
      if (prev && !greekRowDiffers(prev, row)) {
        unchanged += 1;
        continue;
      }
      upsert.run({
        id: newId("greek"),
        position_id: row.position_id,
        delta: row.delta,
        gamma: row.gamma,
        theta: row.theta,
        vega: row.vega,
        iv: row.iv,
      });
      written += 1;
    }
  });
  tx();
  return { written, unchanged };
}

export async function runSchwabGreeksRefresh(db?: Database.Database): Promise<SchwabGreeksRefreshResult> {
  const database = db ?? getDb();
  const snapshotIds = getLatestSchwabSnapshotIds(database);

  if (snapshotIds.length === 0) {
    return {
      ok: false,
      carryForwardApplied: 0,
      updated: 0,
      pricesUpdated: 0,
      error: "No holdings snapshots yet. Run sync first.",
    };
  }

  try {
    const snapshotsJson = JSON.stringify(snapshotIds);
    await yieldEventLoop();
    const carryForwardApplied = carryForwardGreeksFromPriorSnapshots(database, snapshotIds);

    const optionPositions = database
      .prepare(
        `
      SELECT p.id as position_id, s.symbol as symbol, p.quantity as quantity,
             p.metadata_json as metadata_json
      FROM positions p
      JOIN securities s ON s.id = p.security_id
      LEFT JOIN option_greeks og ON og.position_id = p.id
      WHERE p.snapshot_id IN (SELECT value FROM json_each(@snapshots_json))
        AND s.security_type = 'option'
    `,
      )
      .all({ snapshots_json: snapshotsJson }) as Array<{
      position_id: string;
      symbol: string;
      quantity: number;
      metadata_json: string | null;
    }>;

    const symbols = Array.from(new Set(optionPositions.map((p) => p.symbol).filter(Boolean)));
    if (symbols.length === 0) {
      return {
        ok: true,
        carryForwardApplied,
        updated: 0,
        pricesUpdated: 0,
        message: "No option positions found in latest snapshot.",
      };
    }

    const BATCH = 50;
    let updatedCount = 0;
    let pricesUpdated = 0;
    const today = new Date().toISOString().slice(0, 10);
    const closes: QuoteCloseWrite[] = [];

    const updatePositionMark = database.prepare(`
      UPDATE positions
      SET market_value = @market_value
      WHERE id = @position_id
        AND IFNULL(market_value, -1e308) != IFNULL(@market_value, -1e308)
    `);

    const greekWrites: OptionGreekWrite[] = [];

    const rthOpen = isUsEquityRegularSessionOpen();

    const posBySymbol = new Map<
      string,
      Array<{ position_id: string; quantity: number; metadata_json: string | null }>
    >();
    for (const p of optionPositions) {
      if (!posBySymbol.has(p.symbol)) posBySymbol.set(p.symbol, []);
      posBySymbol.get(p.symbol)!.push({
        position_id: p.position_id,
        quantity: p.quantity,
        metadata_json: p.metadata_json,
      });
    }

    for (let i = 0; i < symbols.length; i += BATCH) {
      const batch = symbols.slice(i, i + BATCH);
      const resp = await schwabMarketFetch<QuotePayload>(`/quotes?symbols=${encodeURIComponent(batch.join(","))}`);

      for (const sym of batch) {
        const entry =
          (resp as Record<string, unknown>)[sym] ??
          (resp as Record<string, unknown>)[sym.toUpperCase()] ??
          (resp as Record<string, unknown>)[sym.trim().toUpperCase()];
        const quote = schwabQuoteObjectFromEntry(entry);
        if (!quote) continue;

        const px = pickSchwabQuotePrice(quote);
        if (px != null && px > 0) closes.push({ symbol: sym, date: today, close: px });

        const delta = pickGreek(quote, "delta");
        const gamma = pickGreek(quote, "gamma");
        const theta = pickGreek(quote, "theta");
        const vega = pickGreek(quote, "vega");
        const iv = pickGreek(quote, "volatility") ?? pickGreek(quote, "iv");

        const applyGreeks = shouldApplyGreeksFromSchwabQuote(quote, rthOpen);
        const posRows = posBySymbol.get(sym) ?? [];
        for (const row of posRows) {
          if (px != null && px > 0) {
            const qty = row.quantity ?? 0;
            const multiplier = resolveOptionContractMultiplier(row.metadata_json);
            updatePositionMark.run({
              position_id: row.position_id,
              market_value: qty !== 0 ? optionMarketValueFromMark(px, qty, multiplier) : null,
            });
          }
          if (applyGreeks) {
            greekWrites.push({ position_id: row.position_id, delta, gamma, theta, vega, iv });
          }
        }
        if (applyGreeks) updatedCount++;
      }
    }

    await yieldEventLoop();
    pricesUpdated = writeQuoteCloses(database, closes).written;
    await yieldEventLoop();
    writeOptionGreeks(database, greekWrites);

    return { ok: true, carryForwardApplied, updated: updatedCount, pricesUpdated };
  } catch (e) {
    return {
      ok: false,
      carryForwardApplied: 0,
      updated: 0,
      pricesUpdated: 0,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
