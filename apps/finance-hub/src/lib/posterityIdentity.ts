import type Database from "better-sqlite3";

import { PEYTON_ACCOUNT_ID, RORIE_ACCOUNT_ID } from "@/lib/flavors/registry";

export type FlavorAccountNicknameConflict = {
  accountId: string;
  nickname: string;
  registryFlavor: "rorie" | "peyton";
  nicknameImplies: "rorie" | "peyton";
};

function impliedFlavorFromNickname(nickname: string | null | undefined): "rorie" | "peyton" | null {
  const n = (nickname ?? "").trim().toLowerCase();
  if (!n) return null;
  if (n === "rorie" || n.includes("rorie")) return "rorie";
  if (n === "peyton" || n.includes("peyton")) return "peyton";
  return null;
}

/**
 * Detect registry vs `accounts.nickname` disagreement for the two dedicated Schwab accounts.
 * Does not reassign ownership — callers surface the conflict for a human to confirm.
 */
export function detectFlavorAccountNicknameConflicts(db: Database.Database): FlavorAccountNicknameConflict[] {
  const rows = db
    .prepare(`SELECT id, nickname FROM accounts WHERE id IN (?, ?)`)
    .all(RORIE_ACCOUNT_ID, PEYTON_ACCOUNT_ID) as Array<{ id: string; nickname: string | null }>;

  const expected: Record<string, "rorie" | "peyton"> = {
    [RORIE_ACCOUNT_ID]: "rorie",
    [PEYTON_ACCOUNT_ID]: "peyton",
  };

  const out: FlavorAccountNicknameConflict[] = [];
  for (const row of rows) {
    const implied = impliedFlavorFromNickname(row.nickname);
    const registryFlavor = expected[row.id];
    if (!implied || !registryFlavor || implied === registryFlavor) continue;
    out.push({
      accountId: row.id,
      nickname: (row.nickname ?? "").trim(),
      registryFlavor,
      nicknameImplies: implied,
    });
  }
  return out;
}

export function flavorAccountNicknameConflictMessage(conflicts: readonly FlavorAccountNicknameConflict[]): string | null {
  if (conflicts.length === 0) return null;
  const parts = conflicts.map(
    (c) =>
      `${c.accountId} nickname "${c.nickname}" looks like ${c.nicknameImplies}, but the flavor registry maps it to ${c.registryFlavor}`,
  );
  return `Account identity mismatch: ${parts.join("; ")}. Confirm which child owns schwab_50138076 vs schwab_94558855 before relying on Posterity labels.`;
}
