import Database from "better-sqlite3";

import { getDb } from "@/lib/db";
import { latestSnapshotPerAccountJoinSql } from "@/lib/holdings/latestSnapshots";
import { newId } from "@/lib/id";
import { latestSnapshotId } from "@/lib/snapshots";
import { notPosterityWhereSql } from "@/lib/posterity";

/**
 * Latest holding_snapshots.id per Schwab account (matches Positions / refresh-greeks).
 */
export function getLatestSchwabSnapshotIds(db: Database.Database): string[] {
  const snaps = db
    .prepare(
      `
      SELECT hs.id AS snapshot_id
      FROM holding_snapshots hs
      JOIN accounts a ON a.id = hs.account_id
      ${latestSnapshotPerAccountJoinSql("hs")}
      WHERE a.id LIKE 'schwab_%'
        AND ${notPosterityWhereSql("a")}
      ORDER BY a.name ASC
    `,
    )
    .all() as Array<{ snapshot_id: string }>;

  const ids = snaps.map((r) => r.snapshot_id);
  if (ids.length > 0) return ids;

  const latest = latestSnapshotId(db, "schwab") ?? latestSnapshotId(db);
  return latest ? [latest] : [];
}

/**
 * Schwab sync creates new position rows each run; option_greeks are keyed by position_id.
 * Copy last known Greeks from an older snapshot for the same account + option security when the current row lacks delta.
 *
 * Donor selection excludes the current snapshot id (fixes ties when `as_of` strings match) and orders by `as_of`, then `created_at`.
 */
type CarriedGreek = {
  position_id: string;
  delta: number;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  iv: number | null;
};

/**
 * One statement picks the newest prior greek per account and option security.
 * The old loop ran two queries per open contract (a delta probe and a donor
 * scan of every historical position). Options refresh stacks were dominated
 * by those `.get()` calls.
 */
export function carryForwardGreeksFromPriorSnapshots(db: Database.Database, snapshotIds: string[]): number {
  if (snapshotIds.length === 0) return 0;

  const rows = db
    .prepare(
      `
      WITH current AS (
        SELECT p.id AS position_id, p.security_id AS security_id, hs.account_id AS account_id, hs.id AS snapshot_id
        FROM positions p
        JOIN holding_snapshots hs ON hs.id = p.snapshot_id
        JOIN securities s ON s.id = p.security_id
        LEFT JOIN option_greeks og ON og.position_id = p.id
        WHERE p.snapshot_id IN (SELECT value FROM json_each(@snapshots_json))
          AND s.security_type = 'option'
          AND (
            og.position_id IS NULL
            OR og.delta IS NULL
            OR ABS(og.delta) <= 1e-12
          )
      ),
      ranked AS (
        SELECT
          hs2.account_id AS account_id,
          p2.security_id AS security_id,
          hs2.id AS snapshot_id,
          og.delta AS delta,
          og.gamma AS gamma,
          og.theta AS theta,
          og.vega AS vega,
          og.iv AS iv,
          ROW_NUMBER() OVER (
            PARTITION BY hs2.account_id, p2.security_id
            ORDER BY hs2.as_of DESC, hs2.created_at DESC
          ) AS rn
        FROM positions p2
        JOIN holding_snapshots hs2 ON hs2.id = p2.snapshot_id
        JOIN option_greeks og ON og.position_id = p2.id
        WHERE og.delta IS NOT NULL
          AND ABS(og.delta) > 1e-12
      )
      SELECT
        c.position_id AS position_id,
        r.delta AS delta,
        r.gamma AS gamma,
        r.theta AS theta,
        r.vega AS vega,
        r.iv AS iv
      FROM current c
      JOIN ranked r
        ON r.account_id = c.account_id
       AND r.security_id = c.security_id
       AND r.snapshot_id <> c.snapshot_id
       AND r.rn = (
         SELECT MIN(r2.rn)
         FROM ranked r2
         WHERE r2.account_id = c.account_id
           AND r2.security_id = c.security_id
           AND r2.snapshot_id <> c.snapshot_id
       )
    `,
    )
    .all({ snapshots_json: JSON.stringify(snapshotIds) }) as CarriedGreek[];

  if (rows.length === 0) return 0;

  const upsertCarried = db.prepare(`
    INSERT INTO option_greeks (id, position_id, delta, gamma, theta, vega, iv, updated_at)
    VALUES (@id, @position_id, @delta, @gamma, @theta, @vega, @iv, datetime('now'))
    ON CONFLICT(position_id) DO UPDATE SET
      delta = COALESCE(option_greeks.delta, excluded.delta),
      gamma = COALESCE(option_greeks.gamma, excluded.gamma),
      theta = COALESCE(option_greeks.theta, excluded.theta),
      vega = COALESCE(option_greeks.vega, excluded.vega),
      iv = COALESCE(option_greeks.iv, excluded.iv),
      updated_at = CASE
        WHEN option_greeks.delta IS NULL AND excluded.delta IS NOT NULL THEN excluded.updated_at
        ELSE option_greeks.updated_at
      END
  `);

  const write = db.transaction((batch: CarriedGreek[]) => {
    for (const row of batch) {
      upsertCarried.run({
        id: newId("greek"),
        position_id: row.position_id,
        delta: row.delta,
        gamma: row.gamma,
        theta: row.theta,
        vega: row.vega,
        iv: row.iv,
      });
    }
  });
  // Short transactions so a large carry does not hold the write lock through
  // the whole book. A few hundred contracts fit in one slice.
  const slice = 100;
  for (let i = 0; i < rows.length; i += slice) write(rows.slice(i, i + slice));
  return rows.length;
}

/** Convenience: open DB and carry forward using latest Schwab snapshots (e.g. after HTTP handlers). */
export function carryForwardLatestSchwabGreeks(): number {
  const db = getDb();
  return carryForwardGreeksFromPriorSnapshots(db, getLatestSchwabSnapshotIds(db));
}
