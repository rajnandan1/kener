import { error } from "@sveltejs/kit";
import { BeginningOfDay, GetMinuteStartNowTimestampUTC, GetMinuteStartTimestampUTC } from "$lib/server/tool";

// A local day can be longer than 24 hours when clocks change. Two days covers every time zone.
export const MAX_DAY_RANGE_SECONDS = 2 * 24 * 60 * 60;

const toTimestamp = (value: unknown, fallback: number): number => {
  if (!value) return fallback;
  const timestamp = Number(value);
  // Above the safe range, adding 60 can leave a number unchanged, so a per-minute loop would never end.
  if (!Number.isSafeInteger(timestamp)) error(400, { message: "Timestamps must be whole numbers of seconds" });
  return timestamp;
};

/** Reads the day a visitor asked for. `end` is exclusive. Throws a 400 for a range no single day can have. */
export function ParseDayRange(body: { startOfDayTodayAtTz?: unknown; nowAtTz?: unknown }): {
  start: number;
  end: number;
} {
  const start = toTimestamp(body.startOfDayTodayAtTz, BeginningOfDay());
  const end = GetMinuteStartTimestampUTC(toTimestamp(body.nowAtTz, GetMinuteStartNowTimestampUTC())) + 60;
  // `end` is NaN when the timestamp is too large for a Date. The negated check rejects that too.
  if (!(end - start <= MAX_DAY_RANGE_SECONDS)) error(400, { message: "The time range is longer than one day" });
  return { start, end };
}
