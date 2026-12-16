import type Database from "better-sqlite3";

import { shareWeightedCost, type CostLot, type StockCostBasis } from "@/lib/charts/costBasis";
import type { DataMode } from "@/lib/dataMode";
import type { FlavorId } from "@/lib/flavor";
import { accountsInViewWhereSql, latestSnapshotPerAccountJoinSql } from "@/lib/holdings/latestSnapshots";
import { resolvePositionAveragePrice } from "@/lib/holdings/positionAveragePrice";

type CostRow = {
  symbol: string | null;
  securityType: string | null;
  quantity: number;
  price: number | null;
  metadataJson: string | null;
};

/**
 * Latest holdings snapshot per account, same join the option-strike overlay uses.
 * `positions.price` is the synced average, and `metadata_json.averagePrice` wins when a
 * later refresh overwrote the price column. Stocks and ETFs only (`equity`, `fund`).
 */
export function loadStockCostBasis(
  db: Database.Database,
  symbol: string,
  flavor: FlavorId,
  mode: DataMode,
): StockCostBasis | null {
  const rows = db
    .prepare(
      `SELECT s.symbol AS symbol, s.security_type AS securityType,
              p.quantity AS quantity, p.price AS price, p.metadata_json AS metadataJson
       FROM positions p
       JOIN holding_snapshots hs ON hs.id = p.snapshot_id
       JOIN accounts a ON a.id = hs.account_id
       JOIN securities s ON s.id = p.security_id
       ${latestSnapshotPerAccountJoinSql("hs")}
       WHERE s.security_type IN ('equity', 'fund')
         AND ${accountsInViewWhereSql(flavor, mode, "a")}`,
    )
    .all() as CostRow[];
  const lots: CostLot[] = rows.map((row) => ({
    symbol: row.symbol ?? "",
    securityType: row.securityType,
    quantity: row.quantity,
    averagePrice: resolvePositionAveragePrice(row.price, row.metadataJson),
  }));
  return shareWeightedCost(symbol, lots);
}
