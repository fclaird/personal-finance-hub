import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { chartShortcutAction, type ChartShortcutEvent } from "@/lib/charts/chartShortcuts";

function event(patch: Partial<ChartShortcutEvent> = {}): ChartShortcutEvent {
  return {
    key: "ArrowRight",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    target: { tagName: "DIV" },
    textSelection: "",
    selectedDrawingId: null,
    clipboardReady: false,
    drawingsLocked: false,
    ...patch,
  };
}

describe("chart keyboard shortcuts", () => {
  it("maps Left/Right to mode cycle and Up/Down to overlay cycle", () => {
    assert.deepEqual(chartShortcutAction(event({ key: "ArrowRight" })), { kind: "cycle-mode", direction: 1 });
    assert.deepEqual(chartShortcutAction(event({ key: "ArrowLeft" })), { kind: "cycle-mode", direction: -1 });
    assert.deepEqual(chartShortcutAction(event({ key: "ArrowDown" })), { kind: "cycle-overlay", direction: 1 });
    assert.deepEqual(chartShortcutAction(event({ key: "ArrowUp" })), { kind: "cycle-overlay", direction: -1 });
  });

  it("ignores arrows when focus is in an input or a modifier is held", () => {
    assert.equal(chartShortcutAction(event({ key: "ArrowRight", target: { tagName: "INPUT" } })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowDown", target: { tagName: "TEXTAREA" } })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowLeft", target: { tagName: "SELECT" } })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowUp", target: { tagName: "DIV", isContentEditable: true } })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowRight", metaKey: true })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowDown", ctrlKey: true })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowUp", altKey: true })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowDown", target: { tagName: "DIV", inMaSettings: true } })), null);
  });

  it("copies a selected drawing on Cmd/Ctrl+C unless text is selected", () => {
    assert.deepEqual(
      chartShortcutAction(event({ key: "c", metaKey: true, selectedDrawingId: "line-1" })),
      { kind: "copy-drawing" },
    );
    assert.deepEqual(
      chartShortcutAction(event({ key: "C", ctrlKey: true, selectedDrawingId: "line-1" })),
      { kind: "copy-drawing" },
    );
    assert.equal(chartShortcutAction(event({ key: "c", metaKey: true, selectedDrawingId: "line-1", textSelection: "AAPL" })), null);
    assert.equal(chartShortcutAction(event({ key: "c", metaKey: true })), null);
    assert.equal(chartShortcutAction(event({ key: "c", metaKey: true, selectedDrawingId: "line-1", target: { tagName: "INPUT" } })), null);
  });

  it("pastes from the chart clipboard on Cmd/Ctrl+V when unlocked", () => {
    assert.deepEqual(chartShortcutAction(event({ key: "v", metaKey: true, clipboardReady: true })), { kind: "paste-drawing" });
    assert.deepEqual(chartShortcutAction(event({ key: "V", ctrlKey: true, clipboardReady: true })), { kind: "paste-drawing" });
    assert.equal(chartShortcutAction(event({ key: "v", metaKey: true, clipboardReady: false })), null);
    assert.equal(chartShortcutAction(event({ key: "v", metaKey: true, clipboardReady: true, drawingsLocked: true })), null);
    assert.equal(chartShortcutAction(event({ key: "v", metaKey: true, clipboardReady: true, textSelection: "note" })), null);
  });
});
