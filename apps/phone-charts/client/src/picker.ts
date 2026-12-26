import { PICKER_INTERVALS } from "@/lib/charts/intervals";
import { isPhoneInterval, type PhoneInterval } from "@/lib/phoneCharts/protocol";

export type PhonePickerId = "ticker" | "timeframe" | "views" | null;

export const PHONE_PICKER_INTERVALS = PICKER_INTERVALS.filter(
  (item): item is (typeof PICKER_INTERVALS)[number] & { id: PhoneInterval } => isPhoneInterval(item.id),
);

/** Compact bubble text, e.g. `PLTR ▾` or `D ▾`. */
export function pickerBubbleLabel(text: string): string {
  const clean = text.trim();
  return clean ? `${clean} ▾` : "▾";
}

export function phoneIntervalLabel(interval: PhoneInterval): string {
  return PHONE_PICKER_INTERVALS.find((item) => item.id === interval)?.label ?? interval;
}

/** Tapping the open bubble closes it; tapping the other bubble switches. */
export function nextPhonePicker(current: PhonePickerId, tapped: Exclude<PhonePickerId, null>): PhonePickerId {
  return current === tapped ? null : tapped;
}

export function pickerClosesOnKey(key: string): boolean {
  return key === "Escape";
}

export function pickerSelect<T>(value: T): { value: T; open: null } {
  return { value, open: null };
}
