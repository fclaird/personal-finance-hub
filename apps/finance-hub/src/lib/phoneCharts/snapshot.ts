import type Database from "better-sqlite3";

import { bookOverlayFromRows } from "@/lib/charts/bookOverlay";
import { assetTypeFromMetadata, hiddenChartBookSymbols, type ChartAccountRef, type ChartPositionRef } from "@/lib/charts/chartBookFilter";
import { shareWeightedCost, type CostLot } from "@/lib/charts/costBasis";
import { listWatchlist } from "@/lib/charts/watchlistStore";
import { exposureSize, type SizeBucket } from "@/lib/charts/symbolList";
import type { DataMode } from "@/lib/dataMode";
import type { FlavorId } from "@/lib/flavor";
import { getUnderlyingExposureByBucket, rollupExposureBuckets } from "@/lib/analytics/optionsExposure";
import { accountsInViewWhereSql, latestSnapshotPerAccountJoinSql } from "@/lib/holdings/latestSnapshots";
import { resolvePositionAveragePrice } from "@/lib/holdings/positionAveragePrice";
import { normalizeOptionUnderlying } from "@/lib/options/optionUnderlying";

import { loadPhoneCatalysts } from "@/lib/phoneCharts/catalysts";
import { loadPhonePosture } from "@/lib/phoneCharts/posture";
import { PHONE_SYMBOL_CAP, phoneSymbol, type PhoneBookRow, type PhoneLine, type PhoneSnapshot } from "@/lib/phoneCharts/protocol";

export type ExposureInput = {
  symbol: string;
  spotMarketValue: number;
  syntheticMarketValue: number;
};

export type OptionLegInput = {
  underlying: string;
  strike: number;
  right: "C" | "P";
  quantity: number;
  expiration?: string | null;
};

const EXPIRY_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanExpiration(value: string | null | undefined): string | undefined {
  return value && EXPIRY_RE.test(value) ? value : undefined;
}

type OptionLineRow = {
  symbol: string | null;
  name: string | null;
  underlying: string | null;
  strike: number | null;
  expiration: string | null;
  right: string | null;
  quantity: number;
};

/** One phone line per strike, right, side, and expiry. Contract counts stay on the Mac. */
export function phoneLinesFromOptionRows(symbol: string, rows: readonly OptionLineRow[]): PhoneLine[] {
  const groups = new Map<string, OptionLineRow[]>();
  for (const row of rows) {
    const probe = bookOverlayFromRows(symbol, [row]);
    if (probe.strikes.length === 0) continue;
    const expiration = cleanExpiration(probe.expiries[0] ?? row.expiration) ?? "";
    const list = groups.get(expiration) ?? [];
    list.push(row);
    groups.set(expiration, list);
  }
  const lines: PhoneLine[] = [];
  for (const expiration of [...groups.keys()].sort()) {
    const overlay = bookOverlayFromRows(symbol, groups.get(expiration) ?? []);
    for (const strike of overlay.strikes) {
      lines.push({
        price: strike.strike,
        right: strike.right,
        side: strike.quantity < 0 ? "short" : "long",
        ...(expiration ? { expiration } : {}),
      });
    }
  }
  return lines.sort(
    (a, b) => a.price - b.price || a.right.localeCompare(b.right) || (a.expiration ?? "").localeCompare(b.expiration ?? ""),
  );
}

/**
 * <2%, then up to 5%, then up to and including 15%, then the rest.
 * `share` is abs(spot + synthetic) / sum of those absolutes.
 */
export function sizeBucket(share: number): SizeBucket {
  if (!(share >= 0.02)) return "<2%";
  if (share < 0.05) return "2-5%";
  if (share <= 0.15) return "5-15%";
  return ">15%";
}

function linesFor(symbol: string, legs: readonly OptionLegInput[]): PhoneLine[] {
  return phoneLinesFromOptionRows(
    symbol,
    legs.map((leg) => ({
      symbol: null,
      name: null,
      underlying: leg.underlying,
      strike: leg.strike,
      expiration: cleanExpiration(leg.expiration) ?? null,
      right: leg.right,
      quantity: leg.quantity,
    })),
  );
}

/**
 * Build the phone book from exposure dollars and signed contract counts.
 * The returned object keeps the bucket and the long/short side, and drops the inputs.
 */
export function buildPhoneSnapshot(input: {
  asOf: string;
  exposure: readonly ExposureInput[];
  legs: readonly OptionLegInput[];
  watchlist: readonly string[];
}): PhoneSnapshot {
  const sized = input.exposure
    .map((row) => {
      const symbol = phoneSymbol(row.symbol);
      const size = exposureSize(row);
      return symbol ? { symbol, size } : null;
    })
    .filter((row): row is { symbol: string; size: number } => row != null && row.size !== 0 && Number.isFinite(row.size));

  const bySymbol = new Map<string, number>();
  for (const row of sized) bySymbol.set(row.symbol, (bySymbol.get(row.symbol) ?? 0) + row.size);
  const merged = [...bySymbol.entries()].map(([symbol, size]) => ({ symbol, size }));
  const total = merged.reduce((sum, row) => sum + Math.abs(row.size), 0);
  const ranked = [...merged].sort((a, b) => Math.abs(b.size) - Math.abs(a.size) || a.symbol.localeCompare(b.symbol));
  const kept = ranked.slice(0, PHONE_SYMBOL_CAP);

  const book = kept.map((row): PhoneBookRow => {
    const share = total > 0 ? Math.abs(row.size) / total : 0;
    return {
      symbol: row.symbol,
      bucket: total > 0 ? sizeBucket(share) : "<2%",
      share,
      lines: linesFor(row.symbol, input.legs),
    };
  });

  const watchlist: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.watchlist) {
    const symbol = phoneSymbol(raw);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    watchlist.push(symbol);
    if (watchlist.length >= PHONE_SYMBOL_CAP) break;
  }

  return {
    asOf: input.asOf,
    book,
    watchlist,
  };
}

/** Attach net delta share-equivalents. Dollar exposure stays off the phone. */
export function attachPhoneNetDelta(book: readonly PhoneBookRow[], netDeltaBySymbol: ReadonlyMap<string, number>): PhoneBookRow[] {
  return book.map((row) => {
    const netDelta = netDeltaBySymbol.get(row.symbol);
    if (netDelta == null || !Number.isFinite(netDelta)) return row;
    return { ...row, netDelta };
  });
}

/** Drop 529-only Vanguard funds from the phone book and attach an average-cost price when one exists. */
export function decoratePhoneBook(
  book: readonly PhoneBookRow[],
  hidden: ReadonlySet<string>,
  costs: ReadonlyMap<string, number>,
): PhoneBookRow[] {
  return book
    .filter((row) => !hidden.has(row.symbol))
    .map((row) => {
      const price = costs.get(row.symbol);
      if (price == null || !(price > 0)) return row;
      return { ...row, cost: { price } };
    });
}

/** Symbols the candle push should cover: largest book names, then the watchlist. */
export function phoneCandleSymbols(snapshot: PhoneSnapshot): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const row of snapshot.book) {
    if (seen.has(row.symbol)) continue;
    seen.add(row.symbol);
    out.push(row.symbol);
  }
  for (const symbol of snapshot.watchlist) {
    if (seen.has(symbol)) continue;
    seen.add(symbol);
    out.push(symbol);
    if (out.length >= PHONE_SYMBOL_CAP) break;
  }
  return out.slice(0, PHONE_SYMBOL_CAP);
}

type LegRow = {
  symbol: string | null;
  name: string | null;
  underlying: string | null;
  strike: number | null;
  expiration: string | null;
  right: string | null;
  quantity: number;
};

export function loadPhoneSnapshot(
  db: Database.Database,
  opts: { flavor: FlavorId; dataMode: DataMode; asOf: string },
): PhoneSnapshot {
  const rolled = rollupExposureBuckets(getUnderlyingExposureByBucket(opts.dataMode, undefined, opts.flavor, db));
  const netDeltaBySymbol = new Map<string, number>();
  for (const row of rolled) {
    const symbol = phoneSymbol(row.underlyingSymbol);
    if (!symbol) continue;
    const netDelta = row.heldShares + row.syntheticShares;
    if (!Number.isFinite(netDelta)) continue;
    netDeltaBySymbol.set(symbol, Math.round(netDelta * 100) / 100);
  }
  const exposure = rolled.map((row) => ({
    symbol: row.underlyingSymbol,
    spotMarketValue: row.spotMarketValue,
    syntheticMarketValue: row.syntheticMarketValue,
  }));
  const optionRows = db
    .prepare(
      `SELECT s.symbol AS symbol, s.name AS name, us.symbol AS underlying,
              s.strike_price AS strike, s.expiration_date AS expiration,
              s.option_type AS right, p.quantity AS quantity
       FROM accounts a
       ${latestSnapshotPerAccountJoinSql("hs")}
       JOIN positions p ON p.snapshot_id = hs.id
       JOIN securities s ON s.id = p.security_id
       LEFT JOIN securities us ON us.id = s.underlying_security_id
       WHERE s.security_type = 'option' AND ${accountsInViewWhereSql(opts.flavor, opts.dataMode, "a")}`,
    )
    .all() as LegRow[];
  const overlays = new Map<string, PhoneLine[]>();
  const symbols = new Set<string>();
  for (const row of exposure) {
    const symbol = phoneSymbol(row.symbol);
    if (symbol) symbols.add(symbol);
  }
  // A name held only through options is still a book row. Its strike lines come from these contracts.
  for (const row of optionRows) {
    const symbol = phoneSymbol(normalizeOptionUnderlying(row.underlying, row.symbol));
    if (symbol) symbols.add(symbol);
  }
  for (const symbol of symbols) {
    overlays.set(symbol, phoneLinesFromOptionRows(symbol, optionRows));
  }
  const stockRows = db
    .prepare(
      `SELECT a.id AS accountId, a.name AS accountName, a.nickname AS accountNickname,
              a.type AS accountType, a.account_bucket AS accountBucket,
              s.symbol AS symbol, s.name AS securityName, s.security_type AS securityType,
              p.quantity AS quantity, p.price AS price, p.metadata_json AS metadataJson
       FROM accounts a
       ${latestSnapshotPerAccountJoinSql("hs")}
       JOIN positions p ON p.snapshot_id = hs.id
       JOIN securities s ON s.id = p.security_id
       WHERE s.security_type NOT IN ('option', 'cash')
         AND ${accountsInViewWhereSql(opts.flavor, opts.dataMode, "a")}`,
    )
    .all() as StockRow[];
  const accounts: ChartAccountRef[] = [];
  const seenAccounts = new Set<string>();
  const positions: ChartPositionRef[] = [];
  const lots: CostLot[] = [];
  for (const row of stockRows) {
    if (!seenAccounts.has(row.accountId)) {
      seenAccounts.add(row.accountId);
      accounts.push({
        id: row.accountId,
        name: row.accountName,
        nickname: row.accountNickname,
        type: row.accountType,
        accountBucket: row.accountBucket,
      });
    }
    positions.push({
      accountId: row.accountId,
      symbol: row.symbol,
      securityName: row.securityName,
      securityType: row.securityType,
      assetType: assetTypeFromMetadata(row.metadataJson),
      quantity: row.quantity,
      metadataJson: row.metadataJson,
    });
    lots.push({
      symbol: row.symbol ?? "",
      securityType: row.securityType,
      quantity: row.quantity,
      averagePrice: resolvePositionAveragePrice(row.price, row.metadataJson),
    });
  }
  const costs = new Map<string, number>();
  for (const symbol of symbols) {
    const basis = shareWeightedCost(symbol, lots);
    if (basis) costs.set(symbol, basis.price);
  }
  const built = buildPhoneSnapshot({
    asOf: opts.asOf,
    exposure,
    legs: [],
    watchlist: listWatchlist(db),
  });
  const withLines = built.book.map((row) => ({ ...row, lines: overlays.get(row.symbol) ?? row.lines }));
  const present = new Set(withLines.map((row) => row.symbol));
  // Exposure dollars stay 0 when no underlying price is cached. Keep the name so its strikes still show.
  const syntheticOnly: PhoneBookRow[] = [];
  for (const symbol of [...symbols].sort((a, b) => a.localeCompare(b))) {
    if (present.has(symbol)) continue;
    const lines = overlays.get(symbol) ?? [];
    if (lines.length === 0) continue;
    syntheticOnly.push({ symbol, bucket: "<2%", share: 0, lines });
  }
  const snapshot: PhoneSnapshot = {
    ...built,
    book: attachPhoneNetDelta(
      decoratePhoneBook([...withLines, ...syntheticOnly], hiddenChartBookSymbols(positions, accounts), costs),
      netDeltaBySymbol,
    ),
  };
  try {
    const catalysts = loadPhoneCatalysts(db, snapshot, opts.asOf);
    if (catalysts.length > 0) snapshot.catalysts = catalysts;
  } catch {
    // Earnings tables can be empty on a fresh database.
  }
  try {
    snapshot.posture = loadPhonePosture(db, { flavor: opts.flavor, dataMode: opts.dataMode, book: snapshot.book });
  } catch {
    // Posture stays off when allocation rows cannot be read.
  }
  return snapshot;
}

type StockRow = {
  accountId: string;
  accountName: string | null;
  accountNickname: string | null;
  accountType: string | null;
  accountBucket: string | null;
  symbol: string | null;
  securityName: string | null;
  securityType: string | null;
  quantity: number;
  price: number | null;
  metadataJson: string | null;
};
