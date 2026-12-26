import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { extendedHoursLine } from "@/lib/charts/extendedHoursLine";
import {
  PHONE_EXTENDED_LABEL_BG,
  PHONE_EXTENDED_LABEL_TEXT,
  PHONE_EXTENDED_LINE,
  phoneExtendedGuide,
  phoneExtendedGuideTitle,
} from "./phoneExtendedGuide";

describe("phone extended-hours guide", () => {
  it("labels after-hours once and keeps the line gray", () => {
    const line = extendedHoursLine({
      interval: "1d",
      phase: "afterHours",
      extendedPrice: 97.78,
      regularClose: 97.6,
    });
    assert.ok(line);
    const guide = phoneExtendedGuide(line!);
    assert.equal(phoneExtendedGuideTitle("afterHours"), "AH");
    assert.equal(guide.title, "AH");
    assert.doesNotMatch(guide.title, /AH.*AH|☾|after hours/i);
    assert.equal(guide.color, PHONE_EXTENDED_LINE);
    assert.equal(guide.axisLabelColor, PHONE_EXTENDED_LABEL_BG);
    assert.equal(guide.axisLabelTextColor, PHONE_EXTENDED_LABEL_TEXT);
    assert.match(guide.axisLabelColor, /rgba\(/);
  });

  it("uses a compact PM tag for premarket", () => {
    assert.equal(phoneExtendedGuideTitle("premarket"), "PM");
  });
});
