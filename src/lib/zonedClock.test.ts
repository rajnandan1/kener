import { afterEach, describe, expect, it } from "vitest";
import { localDayStarts } from "./zonedClock";

const HOUR = 3600;
const machineTimezone = process.env.TZ;
const dateIn = (timeZone: string) => {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" });
  return (timestamp: number) => format.format(timestamp * 1000);
};
const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 24 * HOUR * 1000).toISOString().slice(0, 10);

afterEach(() => {
  process.env.TZ = machineTimezone;
});

describe.each(["UTC", "America/Santiago", "Asia/Kolkata", "America/New_York"])("on a machine in %s", (machine) => {
  it.each([
    ["America/New_York", "2026-03-08", 23],
    ["America/New_York", "2026-11-01", 25],
    ["Australia/Lord_Howe", "2026-04-05", 24.5],
    ["Australia/Lord_Howe", "2026-10-04", 23.5],
    ["America/Santiago", "2026-04-04", 25],
    ["America/Santiago", "2026-09-06", 23],
    ["Atlantic/Azores", "2026-03-29", 23],
    ["America/Havana", "2026-11-01", 25],
    ["America/Nuuk", "2026-03-28", 23],
    ["Asia/Kolkata", "2026-03-08", 24],
  ])("%s starts each day at its first second around %s (%d hours)", (timezone, changeDay, hours) => {
    process.env.TZ = machine;
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Calcutta", "Kolkata")).toBe(machine);
    const dateOf = dateIn(timezone);
    for (const daysAfter of [-1, 0, 1, 60]) {
      const today = addDays(changeDay, daysAfter);
      const starts = localDayStarts(timezone, Date.parse(`${today}T12:00:00Z`) / 1000, 90);
      const dates = Array.from({ length: 91 }, (_, i) => addDays(today, i - 89));
      expect(starts.map(dateOf)).toEqual(dates);
      expect(starts.map((start) => dateOf(start - 1))).toEqual(dates.map((date) => addDays(date, -1)));
      const change = dates.indexOf(changeDay);
      if (daysAfter >= 0) expect((starts[change + 1] - starts[change]) / HOUR).toBe(hours);
    }
  });
});

it("throws a RangeError for a timezone Intl cannot resolve", () => {
  expect(() => localDayStarts("Etc/Unknown", 0, 1)).toThrow(RangeError);
});
