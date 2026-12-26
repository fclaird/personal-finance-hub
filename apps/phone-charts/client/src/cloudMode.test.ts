import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  nextPhoneCloudMode,
  phoneBasicCloudOn,
  phoneCloudModeLabel,
  phoneCloudModeOn,
  phoneCloudModeStored,
  phoneHomilySuiteOn,
  phoneVolHoleOn,
  readPhoneCloudMode,
  writePhoneCloudMode,
} from "./cloudMode";

function memory() {
  const box = new Map<string, string>();
  return {
    getItem: (key: string) => box.get(key) ?? null,
    setItem: (key: string, value: string) => {
      box.set(key, value);
    },
  };
}

describe("phone Cloud cycle", () => {
  it("taps through Off, Basic, Vol Hole, Homily, then Off", () => {
    assert.equal(nextPhoneCloudMode("off"), "basic");
    assert.equal(nextPhoneCloudMode("basic"), "volhole");
    assert.equal(nextPhoneCloudMode("volhole"), "homily");
    assert.equal(nextPhoneCloudMode("homily"), "off");
  });

  it("labels the Cloud pill with the active mode", () => {
    assert.equal(phoneCloudModeLabel("off"), "Cloud");
    assert.equal(phoneCloudModeLabel("basic"), "Cloud · Basic");
    assert.equal(phoneCloudModeLabel("volhole"), "Cloud · Vol Hole");
    assert.equal(phoneCloudModeLabel("homily"), "Cloud · Homily");
    assert.equal(phoneCloudModeOn("off"), false);
    assert.equal(phoneCloudModeOn("basic"), true);
    assert.equal(phoneBasicCloudOn("basic"), true);
    assert.equal(phoneBasicCloudOn("volhole"), false);
    assert.equal(phoneVolHoleOn("volhole"), true);
    assert.equal(phoneVolHoleOn("homily"), true);
    assert.equal(phoneHomilySuiteOn("homily"), true);
    assert.equal(phoneHomilySuiteOn("volhole"), false);
  });

  it("stores the cycle and maps older Cloud on/off prefs", () => {
    const storage = memory();
    assert.equal(phoneCloudModeStored(storage), false);
    assert.equal(readPhoneCloudMode(storage, true), "basic");
    assert.equal(readPhoneCloudMode(storage, false), "off");
    storage.setItem("fh.phone.ichimoku.v1", "1");
    assert.equal(readPhoneCloudMode(storage, false), "basic");
    storage.setItem("fh.phone.ichimoku.v1", "0");
    assert.equal(readPhoneCloudMode(storage, true), "off");
    writePhoneCloudMode(storage, "volhole");
    assert.equal(readPhoneCloudMode(storage, false), "volhole");
    assert.equal(storage.getItem("fh.phone.cloud.v1"), "volhole");
    assert.equal(phoneCloudModeStored(storage), true);
  });
});
