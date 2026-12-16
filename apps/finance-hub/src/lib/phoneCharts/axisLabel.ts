const ET = "America/New_York";

const etParts = new Intl.DateTimeFormat("en-US", {
  timeZone: ET,
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parts(timeSec: number): { year: string; month: string; day: string; hour: string; minute: string; second: string } {
  const map: Record<string, string> = {};
  for (const part of etParts.formatToParts(new Date(timeSec * 1000))) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    year: map.year ?? "",
    month: map.month ?? "",
    day: String(Number(map.day)),
    hour: pad(Number.isFinite(hour) ? hour : 0),
    minute: pad(Number(map.minute)),
    second: pad(Number(map.second)),
  };
}

/** TickMarkType values from lightweight-charts. Numeric so callers can pass the enum. */
const YEAR = 0;
const MONTH = 1;
const DAY = 2;
const TIME_WITH_SECONDS = 4;

/**
 * Intraday axis tick in America/New_York.
 * A business-day time (daily, weekly, monthly) returns null so the chart keeps its own label.
 */
export function phoneTickMarkFormatter(time: unknown, tickMarkType: number): string | null {
  if (typeof time !== "number" || !Number.isFinite(time)) return null;
  const row = parts(time);
  if (tickMarkType === YEAR) return row.year;
  if (tickMarkType === MONTH) return row.month;
  if (tickMarkType === DAY) return row.day;
  if (tickMarkType === TIME_WITH_SECONDS) return `${row.hour}:${row.minute}:${row.second}`;
  return `${row.hour}:${row.minute}`;
}

/**
 * Intraday crosshair time in America/New_York, for example "Dec 16, 13:00".
 * Returns null for a calendar bar so the caller can leave the built-in label in place.
 */
export function phoneCrosshairFormatter(time: unknown): string | null {
  if (typeof time !== "number" || !Number.isFinite(time)) return null;
  const row = parts(time);
  return `${row.month} ${row.day}, ${row.hour}:${row.minute}`;
}
