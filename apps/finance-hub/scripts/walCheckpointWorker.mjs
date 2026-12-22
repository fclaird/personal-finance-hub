/**
 * Passive WAL checkpoint on a worker thread.
 * `PRAGMA wal_checkpoint` runs synchronously in the caller. On the request
 * thread that stalls /api/health for the whole copy. This process is the only
 * one blocked.
 */
import { parentPort, workerData } from "node:worker_threads";

import Database from "better-sqlite3";

const journalSizeLimit = Number(workerData.journalSizeLimit);
const JOURNAL_SIZE_LIMIT_BYTES = Number.isFinite(journalSizeLimit) ? journalSizeLimit : 4 * 1024 * 1024;

try {
  const db = new Database(workerData.dbPath, { fileMustExist: true });
  try {
    db.pragma("busy_timeout = 2000");
    db.pragma(`journal_size_limit = ${JOURNAL_SIZE_LIMIT_BYTES}`);
    db.pragma("cache_size = -2048");
    db.pragma("mmap_size = 0");
    db.pragma("soft_heap_limit = 8388608");
    const rows = db.pragma("wal_checkpoint(PASSIVE)", { simple: false });
    const row = Array.isArray(rows) ? rows[0] : undefined;
    const busy = Number(row?.busy ?? 0);
    const log = Number(row?.log ?? 0);
    const checkpointed = Number(row?.checkpointed ?? 0);
    // PASSIVE copies frames but leaves the WAL file at its high-water mark.
    // A completed copy can TRUNCATE without copying again; that drops a 32 MiB
    // leftover. A busy checkpoint is left alone so this thread does not wait
    // on the request connection.
    if (busy === 0 && checkpointed === log) {
      db.pragma("wal_checkpoint(TRUNCATE)");
    }
    parentPort?.postMessage({
      ok: true,
      busy: Number(row?.busy ?? 0),
      log: Number(row?.log ?? 0),
      checkpointed: Number(row?.checkpointed ?? 0),
    });
  } finally {
    db.close();
  }
} catch (err) {
  parentPort?.postMessage({
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  });
}
