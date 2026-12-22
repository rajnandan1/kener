import { afterEach, describe, expect, it, vi } from "vitest";
import { getEndOfDayAtTz, getStartOfDayAtTz } from "./datetime";

describe("getEndOfDayAtTz", () => {
  it("returns a number for a valid zone", () => {
    expect(Number.isFinite(getEndOfDayAtTz("Asia/Kolkata"))).toBe(true);
  });

  it("falls back to UTC for a zone date-fns-tz cannot resolve", () => {
    expect(getEndOfDayAtTz("Etc/Unknown")).toBe(getEndOfDayAtTz("UTC"));
    expect(getStartOfDayAtTz("Etc/Unknown")).toBe(getStartOfDayAtTz("UTC"));
  });

  // #939: a day with a daylight-saving change is 23 or 25 hours long, not 86400 seconds.
  describe("on a daylight-saving change day", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("ends at the next local midnight on a 23-hour day", () => {
      vi.useFakeTimers({ now: new Date("2026-03-08T16:00:00Z") });
      expect(getEndOfDayAtTz("America/New_York")).toBe(Date.parse("2026-03-09T04:00:00Z") / 1000);
    });

    it("ends at the next local midnight on a 25-hour day", () => {
      vi.useFakeTimers({ now: new Date("2026-11-01T16:00:00Z") });
      expect(getEndOfDayAtTz("America/New_York")).toBe(Date.parse("2026-11-02T05:00:00Z") / 1000);
    });

    it("ends when the next day starts in a zone that skips midnight", () => {
      vi.useFakeTimers({ now: new Date("2026-09-05T16:00:00Z") });
      expect(getEndOfDayAtTz("America/Santiago")).toBe(Date.parse("2026-09-06T04:00:00Z") / 1000);
    });

    it("does not use the browser's zone when it differs from the selected one", () => {
      const browserZone = process.env.TZ;
      process.env.TZ = "America/Santiago";
      try {
        vi.useFakeTimers({ now: new Date("2026-09-05T16:00:00Z") });
        expect(getEndOfDayAtTz("UTC")).toBe(Date.parse("2026-09-06T00:00:00Z") / 1000);
        vi.setSystemTime(new Date("2026-09-06T16:00:00Z"));
        expect(getStartOfDayAtTz("UTC")).toBe(Date.parse("2026-09-06T00:00:00Z") / 1000);
      } finally {
        process.env.TZ = browserZone;
      }
    });

    it("gives the end of a past day", () => {
      const noon = Date.parse("2026-03-08T16:00:00Z") / 1000;
      expect(getEndOfDayAtTz("America/New_York", noon)).toBe(Date.parse("2026-03-09T04:00:00Z") / 1000);
    });
  });
});
