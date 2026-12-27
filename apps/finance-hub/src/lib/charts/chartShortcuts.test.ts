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
  it("maps Left/Right to mode cycle and bare 0 to overlay cycle", () => {
    assert.deepEqual(chartShortcutAction(event({ key: "ArrowRight" })), { kind: "cycle-mode", direction: 1 });
    assert.deepEqual(chartShortcutAction(event({ key: "ArrowLeft" })), { kind: "cycle-mode", direction: -1 });
    assert.deepEqual(chartShortcutAction(event({ key: "0" })), { kind: "cycle-overlay" });
  });

  it("does not consume ArrowUp or ArrowDown so ticker switching can keep them", () => {
    assert.equal(chartShortcutAction(event({ key: "ArrowUp" })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowDown" })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowUp", target: { tagName: "DIV" } })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowDown", target: { tagName: "DIV" } })), null);
  });

  it("ignores mode and overlay keys when focus is in an input or a modifier is held", () => {
    assert.equal(chartShortcutAction(event({ key: "ArrowRight", target: { tagName: "INPUT" } })), null);
    assert.equal(chartShortcutAction(event({ key: "0", target: { tagName: "TEXTAREA" } })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowLeft", target: { tagName: "SELECT" } })), null);
    assert.equal(chartShortcutAction(event({ key: "0", target: { tagName: "DIV", isContentEditable: true } })), null);
    assert.equal(chartShortcutAction(event({ key: "ArrowRight", metaKey: true })), null);
    assert.equal(chartShortcutAction(event({ key: "0", ctrlKey: true })), null);
    assert.equal(chartShortcutAction(event({ key: "0", metaKey: true })), null);
    assert.equal(chartShortcutAction(event({ key: "0", altKey: true })), null);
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
