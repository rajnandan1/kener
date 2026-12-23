import { getUnixTime } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { localDayStarts } from "$lib/zonedClock";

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
  return localDayStarts(resolveTimezone(timezone), getUnixTime(new Date()), 1)[0];
}

/**
 * Get end of day timestamp for a given timezone
 * @param timezone - IANA timezone string (e.g., "America/New_York"); UTC when date-fns-tz cannot resolve it
 * @param timestamp - Any second of the day (default: now)
 * @returns End of day in the given timezone as Unix timestamp (seconds)
 */
export function getEndOfDayAtTz(timezone: string, timestamp: number = getUnixTime(new Date())): number {
  return localDayStarts(resolveTimezone(timezone), timestamp, 1)[1];
}
