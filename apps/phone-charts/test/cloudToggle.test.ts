import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_INDICATORS } from "../../finance-hub/src/lib/charts/indicatorSettings";
import { resolvePhoneIchimoku } from "../../finance-hub/src/lib/phoneCharts/ichimoku";
import { PHONE_ICHIMOKU_KEY, readPhoneIchimoku, writePhoneIchimoku } from "../../finance-hub/src/lib/phoneCharts/prefs";
import { nextPhoneCloudMode, readPhoneCloudMode, writePhoneCloudMode } from "../client/src/cloudMode";

function memory() {
  const box = new Map<string, string>();
  return {
    getItem: (key: string) => box.get(key) ?? null,
    setItem: (key: string, value: string) => {
      box.set(key, value);
    },
  };
}

describe("phone Cloud toggle", () => {
  it("stores the phone choice and otherwise follows the synced desktop visibility", () => {
    const storage = memory();
    const desktop = resolvePhoneIchimoku({ ...DEFAULT_INDICATORS.ichimoku, visible: false });
    assert.equal(readPhoneIchimoku(storage, desktop.visible), false);
    writePhoneIchimoku(storage, true);
    assert.equal(storage.getItem(PHONE_ICHIMOKU_KEY), "1");
    assert.equal(readPhoneIchimoku(storage, desktop.visible), true);
  });

  it("cycles Cloud through Basic, Vol Hole, and Homily after the legacy on/off pref", () => {
    const storage = memory();
    writePhoneIchimoku(storage, true);
    assert.equal(readPhoneCloudMode(storage, false), "basic");
    writePhoneCloudMode(storage, nextPhoneCloudMode("basic"));
    assert.equal(readPhoneCloudMode(storage, false), "volhole");
    writePhoneCloudMode(storage, nextPhoneCloudMode("volhole"));
    assert.equal(readPhoneCloudMode(storage, false), "homily");
    writePhoneCloudMode(storage, nextPhoneCloudMode("homily"));
    assert.equal(readPhoneCloudMode(storage, true), "off");
  });
});
