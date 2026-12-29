import assert from "node:assert/strict";
import test from "node:test";

import { navigationShortcutUsesAlt } from "./navigationShortcuts";

test("navigation shortcuts require Alt and ignore unmodified arrows", () => {
  assert.equal(navigationShortcutUsesAlt({ altKey: false, metaKey: false, ctrlKey: false }), false);
  assert.equal(navigationShortcutUsesAlt({ altKey: true, metaKey: false, ctrlKey: false }), true);
  assert.equal(navigationShortcutUsesAlt({ altKey: true, metaKey: true, ctrlKey: false }), false);
});
