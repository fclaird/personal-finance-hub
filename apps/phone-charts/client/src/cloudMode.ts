export const PHONE_CLOUD_MODES = ["off", "basic", "volhole", "homily"] as const;

export type PhoneCloudMode = (typeof PHONE_CLOUD_MODES)[number];

export const PHONE_CLOUD_MODE_KEY = "fh.phone.cloud.v1";

const MODE_SET = new Set<string>(PHONE_CLOUD_MODES);

export function isPhoneCloudMode(value: string | null | undefined): value is PhoneCloudMode {
  return value != null && MODE_SET.has(value);
}

/** Tap order: Off → Basic Cloud → Vol Hole → Homily / Singapore → Off. */
export function nextPhoneCloudMode(mode: PhoneCloudMode): PhoneCloudMode {
  const index = PHONE_CLOUD_MODES.indexOf(mode);
  return PHONE_CLOUD_MODES[(index + 1) % PHONE_CLOUD_MODES.length] ?? "off";
}

export function phoneCloudModeLabel(mode: PhoneCloudMode): string {
  if (mode === "basic") return "Cloud · Basic";
  if (mode === "volhole") return "Cloud · Vol Hole";
  if (mode === "homily") return "Cloud · Homily";
  return "Cloud";
}

export function phoneCloudModeOn(mode: PhoneCloudMode): boolean {
  return mode !== "off";
}

export function phoneBasicCloudOn(mode: PhoneCloudMode): boolean {
  return mode === "basic";
}

export function phoneVolHoleOn(mode: PhoneCloudMode): boolean {
  return mode === "volhole" || mode === "homily";
}

export function phoneHomilySuiteOn(mode: PhoneCloudMode): boolean {
  return mode === "homily";
}

type Storage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

/**
 * Phone Cloud cycle. A stored mode wins. Older Cloud on/off prefs map to Basic or Off.
 * Unset follows the synced desktop Ichimoku visibility.
 */
export function readPhoneCloudMode(
  storage: Storage,
  desktopVisible: boolean,
  legacyIchimoku: string | null = storage.getItem("fh.phone.ichimoku.v1"),
): PhoneCloudMode {
  const raw = storage.getItem(PHONE_CLOUD_MODE_KEY);
  if (isPhoneCloudMode(raw)) return raw;
  if (legacyIchimoku === "1") return "basic";
  if (legacyIchimoku === "0") return "off";
  return desktopVisible ? "basic" : "off";
}

export function writePhoneCloudMode(storage: Storage, mode: PhoneCloudMode): void {
  storage.setItem(PHONE_CLOUD_MODE_KEY, mode);
  storage.setItem("fh.phone.ichimoku.v1", mode === "off" ? "0" : "1");
}

export function phoneCloudModeStored(storage: Storage): boolean {
  return isPhoneCloudMode(storage.getItem(PHONE_CLOUD_MODE_KEY)) || storage.getItem("fh.phone.ichimoku.v1") === "1" || storage.getItem("fh.phone.ichimoku.v1") === "0";
}
