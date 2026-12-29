import fs from "node:fs";
import path from "node:path";

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";

import { PEYTON_ACCOUNT_ID, RORIE_ACCOUNT_ID } from "@/lib/flavors/registry";
import {
  detectFlavorAccountNicknameConflicts,
  flavorAccountNicknameConflictMessage,
} from "@/lib/posterityIdentity";

function createTestDb(): Database.Database {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(fs.readFileSync(path.join(process.cwd(), "src", "db", "schema.sql"), "utf-8"));
  db.prepare(
    `INSERT INTO institution_connections (id, type, display_name, status) VALUES ('c1', 'schwab', 'S', 'active')`,
  ).run();
  return db;
}

function insertAccount(db: Database.Database, id: string, nickname: string | null) {
  db.prepare(
    `INSERT INTO accounts (id, connection_id, name, nickname, account_bucket, type) VALUES (?, 'c1', ?, ?, 'brokerage', 'brokerage')`,
  ).run(id, id, nickname);
}

describe("posterity flavor nickname conflicts", () => {
  it("flags schwab_50138076 nicknamed rorie against the peyton registry mapping", () => {
    const db = createTestDb();
    insertAccount(db, PEYTON_ACCOUNT_ID, "rorie");
    insertAccount(db, RORIE_ACCOUNT_ID, null);
    const conflicts = detectFlavorAccountNicknameConflicts(db);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0]!.accountId, "schwab_50138076");
    assert.equal(conflicts[0]!.registryFlavor, "peyton");
    assert.equal(conflicts[0]!.nicknameImplies, "rorie");
    const msg = flavorAccountNicknameConflictMessage(conflicts);
    assert.ok(msg);
    assert.match(msg, /schwab_50138076/);
    assert.match(msg, /schwab_94558855/);
  });

  it("stays quiet when nicknames agree with the registry or are blank", () => {
    const db = createTestDb();
    insertAccount(db, PEYTON_ACCOUNT_ID, "peyton");
    insertAccount(db, RORIE_ACCOUNT_ID, "rorie");
    assert.deepEqual(detectFlavorAccountNicknameConflicts(db), []);
  });
});
