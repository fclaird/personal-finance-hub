import type { ExtendedHoursLine } from "@/lib/charts/extendedHoursLine";

/** Gray reference line. After-hours is context, not a second last-price marker. */
export const PHONE_EXTENDED_LINE = "#a1a1aa";
export const PHONE_EXTENDED_LABEL_BG = "rgba(63, 63, 70, 0.52)";
export const PHONE_EXTENDED_LABEL_TEXT = "#d4d4d8";

export type PhoneExtendedGuide = {
  price: number;
  color: string;
  title: string;
  axisLabelColor: string;
  axisLabelTextColor: string;
};

/** Compact right-scale tag. The axis already prints the price, so the title is only AH or PM. */
export function phoneExtendedGuideTitle(phase: ExtendedHoursLine["phase"]): string {
  return phase === "premarket" ? "PM" : "AH";
}

export function phoneExtendedGuide(line: ExtendedHoursLine): PhoneExtendedGuide {
  return {
    price: line.price,
    color: PHONE_EXTENDED_LINE,
    title: phoneExtendedGuideTitle(line.phase),
    axisLabelColor: PHONE_EXTENDED_LABEL_BG,
    axisLabelTextColor: PHONE_EXTENDED_LABEL_TEXT,
  };
}
