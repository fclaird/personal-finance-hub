import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { LAB_PALETTE, labPrimaryButton, labSecondaryAction } from "@/lib/strategyLab/palette";

describe("strategy lab dark palette", () => {
  it("uses bright series colors and a light stock line", () => {
    assert.deepEqual(LAB_PALETTE.series.slice(0, 4), ["#4ade80", "#22d3ee", "#fbbf24", "#e879f9"]);
    assert.ok(LAB_PALETTE.series.length >= 8);
    assert.equal(LAB_PALETTE.stock, "#d4d4d8");
    assert.ok(LAB_PALETTE.line >= 2.5);
    assert.ok(LAB_PALETTE.zoneOpacity >= 0.25);
    assert.notEqual(LAB_PALETTE.axis.toLowerCase(), "#666666");
  });

  it("gives launch actions an emerald primary and a tinted secondary", () => {
    assert.match(labPrimaryButton, /dark:bg-emerald-500/);
    assert.match(labPrimaryButton, /dark:text-zinc-950/);
    assert.match(labPrimaryButton, /bg-emerald-600/);
    assert.match(labPrimaryButton, /focus-visible:ring-2/);
    assert.match(labSecondaryAction, /dark:border-emerald-500\/60/);
    assert.match(labSecondaryAction, /dark:text-emerald-200/);
    assert.match(labSecondaryAction, /text-emerald-950/);
    assert.equal(labPrimaryButton.includes("bg-zinc-900"), false);
    assert.equal(labSecondaryAction.includes("bg-zinc-900"), false);
  });
});
