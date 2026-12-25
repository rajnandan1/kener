import { describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/db/db", () => ({ default: {} }));

import { MAX_DAY_RANGE_SECONDS, ParseDayRange } from "./dayRange";
import monitorDayStatus from "./monitor-day-status/post";
import monitorDayLatency from "./monitor-day-latency/post";
import monitorDayIncidents from "./monitor-day-incidents/post";
import monitorDayMaintenances from "./monitor-day-maintenances/post";

const START = Date.UTC(2026, 11, 1) / 1000;
const HOUR = 3600;

describe("ParseDayRange", () => {
  it.each([23, 24, 25, 26])("accepts a local day of %i hours", (hours) => {
    const end = START + hours * HOUR;
    expect(ParseDayRange({ startOfDayTodayAtTz: START, nowAtTz: end - 60 })).toEqual({ start: START, end });
  });

  it("accepts numeric strings", () => {
    expect(ParseDayRange({ startOfDayTodayAtTz: String(START), nowAtTz: String(START + HOUR) })).toEqual({
      start: START,
      end: START + HOUR + 60,
    });
  });

  it("falls back to today when the body has no range", () => {
    const { start, end } = ParseDayRange({});
    expect(end).toBeGreaterThan(start);
    expect(end - start).toBeLessThanOrEqual(24 * HOUR);
  });

  it("accepts a range at the limit and rejects one minute more", () => {
    const nowAtTz = START + MAX_DAY_RANGE_SECONDS;
    expect(ParseDayRange({ startOfDayTodayAtTz: START, nowAtTz: nowAtTz - 60 }).end).toBe(nowAtTz);
    expect(() => ParseDayRange({ startOfDayTodayAtTz: START, nowAtTz })).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });

  it.each(["abc", "12abc", 1.5, {}, "Infinity"])("rejects %j as a timestamp", (value) => {
    expect(() => ParseDayRange({ startOfDayTodayAtTz: value, nowAtTz: START })).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });
});

describe.each([
  ["monitor-day-status", monitorDayStatus],
  ["monitor-day-latency", monitorDayLatency],
  ["monitor-day-incidents", monitorDayIncidents],
  ["monitor-day-maintenances", monitorDayMaintenances],
])("POST /dashboard-apis/%s", (_name, post) => {
  it.each([
    ["a huge end", 1, 1_000_000_000_000],
    // A safe integer, but past the last moment a Date can hold.
    ["an end no Date can hold", START, 10_000_000_000_000],
    ["a huge negative start", -10_000_000_000_000, START],
    // 1e20 + 60 === 1e20, so the per-minute loop would never advance.
    ["a short range past the safe integers", 1e20, 1e20 + 65536],
  ])("rejects %s before it reads the database", async (_case, startOfDayTodayAtTz, nowAtTz) => {
    const req = { body: { tag: "api", startOfDayTodayAtTz, nowAtTz } } as unknown as Parameters<typeof post>[0];
    await expect(post(req)).rejects.toMatchObject({ status: 400 });
  });
});
