import { fromZonedTime } from "date-fns-tz";

export const DAY_MS = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timezone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  formatters.set(timezone, formatter);
  return formatter;
}

// date-fns-tz getTimezoneOffset reads its date as a local time of the server, so it cannot give the offset at an instant.
export function offsetAt(timezone: string, instantMs: number): number {
  const part = Object.fromEntries(
    formatterFor(timezone)
      .formatToParts(instantMs)
      .map((p) => [p.type, Number(p.value)]),
  );
  const wallMs = Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
  return wallMs - Math.floor(instantMs / 1000) * 1000;
}

// RFC 5545 section 3.3.5: a missing local time uses the offset before the gap, and a repeated local time its first occurrence.
// fromZonedTime uses the offset after the gap, and its choice for a repeated time changes with the server timezone.
export function wallClockToInstant(wallMs: number, timezone: string): number {
  const instantMs = fromZonedTime(new Date(wallMs).toISOString().slice(0, 19), timezone).getTime();
  const before = offsetAt(timezone, instantMs - DAY_MS);
  const after = offsetAt(timezone, instantMs + DAY_MS);
  if (before === after) return instantMs;
  const larger = Math.max(before, after);
  return offsetAt(timezone, wallMs - larger) === larger ? wallMs - larger : wallMs - Math.min(before, after);
}

/** The first second of each of the `days` local days up to the day of `timestamp`, then of the day after it. Throws a RangeError for an unknown timezone. */
export function localDayStarts(timezone: string, timestamp: number, days: number): number[] {
  const wallMs = timestamp * 1000 + offsetAt(timezone, timestamp * 1000);
  const midnightMs = Math.floor(wallMs / DAY_MS) * DAY_MS;
  return Array.from(
    { length: days + 1 },
    (_, day) => wallClockToInstant(midnightMs + (day + 1 - days) * DAY_MS, timezone) / 1000,
  );
}
