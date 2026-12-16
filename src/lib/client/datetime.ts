import { getUnixTime, startOfDay } from "date-fns";
import { toZonedTime, fromZonedTime, formatInTimeZone } from "date-fns-tz";

/**
 * @param timezone - IANA timezone string (e.g., "America/New_York")
 * @returns The timezone, or "UTC" when date-fns-tz cannot resolve it (e.g. "Etc/Unknown")
 */
export function resolveTimezone(timezone: string): string {
  return Number.isNaN(toZonedTime(new Date(), timezone).getTime()) ? "UTC" : timezone;
}

/**
 * Get start of day timestamp for a given timezone
 * @param timezone - IANA timezone string (e.g., "America/New_York"); UTC when date-fns-tz cannot resolve it
 * @returns Start of day in the given timezone as Unix timestamp (seconds)
 */
export function getStartOfDayAtTz(timezone: string): number {
  const tz = resolveTimezone(timezone);
  const startOfZonedDay = startOfDay(toZonedTime(new Date(), tz));
  return getUnixTime(fromZonedTime(startOfZonedDay, tz));
}

/**
 * Get end of day timestamp for a given timezone
 * @param timezone - IANA timezone string (e.g., "America/New_York"); UTC when date-fns-tz cannot resolve it
 * @returns End of day in the given timezone as Unix timestamp (seconds)
 */
export function getEndOfDayAtTz(timezone: string): number {
  const tz = resolveTimezone(timezone);
  // Do the date math in UTC so neither the browser's zone nor a DST change can shift it (#939).
  const [year, month, day] = formatInTimeZone(new Date(), tz, "yyyy-MM-dd").split("-").map(Number);
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  const midnight = fromZonedTime(`${tomorrow}T00:00:00`, tz);
  if (formatInTimeZone(midnight, tz, "yyyy-MM-dd") === tomorrow) return getUnixTime(midnight);
  // Where DST starts at midnight (e.g. America/Santiago), 00:00 does not exist and the day starts at 01:00.
  return getUnixTime(fromZonedTime(`${tomorrow}T01:00:00`, tz));
}
