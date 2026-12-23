import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { page as browserPage } from "vitest/browser";
import { page } from "$app/state";
import { timezone } from "$lib/stores/timezone";
import StatusBarCalendar from "./StatusBarCalendar.svelte";
import type { TimestampStatusCount } from "$lib/server/types/db";

// The browser context is pinned to UTC (see vite.config.ts), so the timezone store
// (which defaults to browser TZ) is deterministic; noon UTC keeps fixtures safe too.
const NOON_UTC = 1768478400; // 2026-01-15T12:00:00Z

const day = (overrides: Partial<TimestampStatusCount>): TimestampStatusCount => ({
  ts: NOON_UTC,
  countOfUp: 0,
  countOfDown: 0,
  countOfDegraded: 0,
  countOfMaintenance: 0,
  avgLatency: 0,
  maxLatency: 0,
  minLatency: 0,
  ...overrides,
});

describe("StatusBarCalendar", () => {
  it("labels the canvas with the number of days", async () => {
    const data = [day({ countOfUp: 10 }), day({ countOfUp: 10 }), day({ countOfUp: 10 })];
    const screen = await render(StatusBarCalendar, { data, monitorTag: "test-monitor", disableClick: true });

    await expect.element(screen.getByLabelText("Status calendar showing 3-day uptime data")).toBeInTheDocument();
  });

  it("shows status summary, date, and latency in the tooltip of the hovered day", async () => {
    // Three bars: hovering the canvas center lands on the middle bar (index 1),
    // which is 90% down => "Major System Outage" (>= 75% threshold).
    const data = [
      day({ countOfUp: 100 }),
      day({ countOfDown: 90, countOfUp: 10, avgLatency: 250 }),
      day({ countOfUp: 90, countOfDegraded: 10 }),
    ];
    const screen = await render(StatusBarCalendar, { data, monitorTag: "test-monitor", disableClick: true });

    await screen.getByLabelText("Status calendar showing 3-day uptime data").hover();

    await expect.element(screen.getByText("Major System Outage")).toBeInTheDocument();
    // page.data.dateAndTimeFormat.dateOnly is mocked as "yyyy-MM-dd" in vitest-setup-client.ts
    await expect.element(screen.getByText("2026-01-15", { exact: false })).toBeInTheDocument();
    await expect.element(screen.getByText("250ms")).toBeInTheDocument();
  });

  it("shows the tooltip for separated bars too", async () => {
    const data = [day({ countOfUp: 100 }), day({ countOfDown: 90, countOfUp: 10 }), day({ countOfUp: 100 })];
    const screen = await render(StatusBarCalendar, {
      data,
      monitorTag: "test-monitor",
      disableClick: true,
      layout: "SEPARATED",
    });

    await screen.getByLabelText("Status calendar showing 3-day uptime data").hover();

    await expect.element(screen.getByText("Major System Outage")).toBeInTheDocument();
  });

  it("reports a partial outage when downtime is below the 75% threshold", async () => {
    const data = [day({ countOfUp: 100 }), day({ countOfDown: 20, countOfUp: 80 }), day({ countOfUp: 100 })];
    const screen = await render(StatusBarCalendar, { data, monitorTag: "test-monitor", disableClick: true });

    await screen.getByLabelText("Status calendar showing 3-day uptime data").hover();

    await expect.element(screen.getByText("Partial System Outage")).toBeInTheDocument();
  });
});

describe("day popup of a clicked bar", () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  const loadedAt = page.data.nowAtTz;
  const fetchDay = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 500 }));

  beforeEach(() => {
    timezone.init();
    timezone.setTimezone("America/New_York");
    page.data.nowAtTz = at("2026-12-01T00:00:00Z");
    fetchDay.mockClear();
    vi.stubGlobal("fetch", fetchDay);
  });
  afterEach(() => {
    timezone.setTimezone("UTC");
    page.data.nowAtTz = loadedAt;
    vi.unstubAllGlobals();
  });

  it.each([
    { bar: 1, starts: ["2026-03-07T05:00Z", "2026-03-08T05:00Z", "2026-03-09T04:00Z"], minutes: 1380 },
    { bar: 1, starts: ["2026-10-31T04:00Z", "2026-11-01T04:00Z", "2026-11-02T05:00Z"], minutes: 1500 },
    { bar: 1, starts: ["2026-03-08T04:00Z", "2026-03-09T04:00Z", "2026-03-10T04:00Z"], minutes: 1440 },
    { bar: 2, starts: ["2026-10-30T04:00Z", "2026-10-31T04:00Z", "2026-11-01T04:00Z"], minutes: 1500 },
    { bar: 1, starts: ["2026-03-06T04:00Z", "2026-03-07T04:00Z", "2026-03-08T04:00Z"], minutes: 1440 },
  ])("asks for the $minutes minutes of bar $bar of $starts", async ({ bar, starts, minutes }) => {
    const data = starts.map((start) => day({ ts: at(start), countOfUp: 10 }));
    const screen = await render(StatusBarCalendar, { data, monitorTag: "test-monitor" });
    const canvas = screen.getByLabelText("Status calendar showing 3-day uptime data");
    const { width, height } = canvas.element().getBoundingClientRect();
    await canvas.click({ position: { x: ((bar + 0.5) * width) / 3, y: height / 2 } });

    await vi.waitFor(() => expect(fetchDay).toHaveBeenCalledTimes(4));
    for (const [, init] of fetchDay.mock.calls) {
      const { startOfDayTodayAtTz, nowAtTz } = JSON.parse(String(init.body));
      expect(startOfDayTodayAtTz).toBe(at(starts[bar]));
      expect((nowAtTz - startOfDayTodayAtTz) / 60 + 1).toBe(minutes);
    }
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(at(starts[bar]) * 1000);
    await expect.element(browserPage.getByRole("dialog").getByRole("heading")).toHaveTextContent(date);
  });
});
