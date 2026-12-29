import type Database from "better-sqlite3";

export type PosteritySnapshotSummary = {
  snapshotId: string | null;
  asOf: string | null;
  cashBalance: number;
  equityMarketValue: number;
  totalAccountValue: number;
};

export function latestPosteritySnapshot(
  db: Database.Database,
  accountId: string,
): { snapshotId: string; asOf: string } | null {
  const snap = db
    .prepare(
      `
      SELECT hs.id AS snapshot_id, hs.as_of AS as_of
      FROM holding_snapshots hs
      WHERE hs.account_id = ?
        AND hs.as_of = (SELECT MAX(hs2.as_of) FROM holding_snapshots hs2 WHERE hs2.account_id = hs.account_id)
      LIMIT 1
    `,
    )
    .get(accountId) as { snapshot_id: string; as_of: string } | undefined;
  if (!snap) return null;
  return { snapshotId: snap.snapshot_id, asOf: snap.as_of };
}

export function posteritySnapshotSummary(db: Database.Database, accountId: string): PosteritySnapshotSummary {
  const snap = latestPosteritySnapshot(db, accountId);
  if (!snap) {
    return { snapshotId: null, asOf: null, cashBalance: 0, equityMarketValue: 0, totalAccountValue: 0 };
  }
  const cashRow = db
    .prepare(
      `
      SELECT COALESCE(SUM(COALESCE(p.market_value, p.quantity, 0)), 0) AS cash
      FROM positions p
      JOIN securities s ON s.id = p.security_id
      WHERE p.snapshot_id = ? AND s.security_type = 'cash'
    `,
    )
    .get(snap.snapshotId) as { cash: number };
  const equityRow = db
    .prepare(
      `
      SELECT COALESCE(SUM(COALESCE(p.market_value, 0)), 0) AS mv
      FROM positions p
      JOIN securities s ON s.id = p.security_id
      WHERE p.snapshot_id = ? AND s.security_type != 'cash'
    `,
    )
    .get(snap.snapshotId) as { mv: number };
  const cashBalance = cashRow.cash ?? 0;
  const equityMarketValue = equityRow.mv ?? 0;
  return {
    snapshotId: snap.snapshotId,
    asOf: snap.asOf,
    cashBalance,
    equityMarketValue,
    totalAccountValue: equityMarketValue + cashBalance,
  };
}
