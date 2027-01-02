import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { page as browserPage } from "vitest/browser";
import { page } from "$app/state";
import { resetMode, setMode } from "mode-watcher";
import { timezone } from "$lib/stores/timezone";
import StatusBarCalendar from "./StatusBarCalendar.svelte";
import type { TimestampStatusCount } from "$lib/server/types/db";
import trackEvent from "$lib/beacon";

vi.mock("$lib/beacon", () => ({ default: vi.fn() }));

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
  latencyCount: 0,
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
      day({ countOfDown: 90, countOfUp: 10, avgLatency: 250, latencyCount: 100 }),
      day({ countOfUp: 90, countOfDegraded: 10 }),
    ];
    const screen = await render(StatusBarCalendar, { data, monitorTag: "test-monitor", disableClick: true });

    await screen.getByLabelText("Status calendar showing 3-day uptime data").hover();

    await expect.element(screen.getByText("Major System Outage")).toBeInTheDocument();
    // page.data.dateAndTimeFormat.dateOnly is mocked as "yyyy-MM-dd" in vitest-setup-client.ts
    await expect.element(screen.getByText("2026-01-15", { exact: false })).toBeInTheDocument();
    await expect.element(screen.getByText("250ms")).toBeInTheDocument();
  });

  it.each([
    ["0 items", { unit: "items" }, 0],
    ["-4.5 °C", { unit: "°C" }, -4.5],
  ])("shows %s in the tooltip", async (text, display, avgLatency) => {
    const data = day({ countOfUp: 100, avgLatency, latencyCount: 100 });
    const screen = await render(StatusBarCalendar, {
      data: [data, data, data],
      monitorTag: "test-monitor",
      disableClick: true,
      display,
    });

    await screen.getByLabelText("Status calendar showing 3-day uptime data").hover();

    await expect.element(screen.getByText(text)).toBeInTheDocument();
  });

  it.each([
    ["a time of 0 without a unit", null, { latencyCount: 100 }],
    ["a day without readings", { unit: "items" }, { latencyCount: 0 }],
  ])("shows no value for %s", async (_name, display, reading) => {
    const data = day({ countOfUp: 100, ...reading });
    const screen = await render(StatusBarCalendar, {
      data: [data, data, data],
      monitorTag: "test-monitor",
      disableClick: true,
      display,
    });

    await screen.getByLabelText("Status calendar showing 3-day uptime data").hover();

    await expect.element(screen.getByText("2026-01-15", { exact: false })).toBeInTheDocument();
    // The separator before the value
    await expect.element(screen.getByText("|")).not.toBeInTheDocument();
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

const UP = "#22c55e";
const DOWN = "#ef4444";
const DEGRADED = "#eab308";
const MAINTENANCE = "#3b82f6";
const NO_DATA = "#e4e4e7";

// Every color inside the middle one of three bars, which has square corners in the joined layout
async function middleBarColors(
  data: TimestampStatusCount,
  props: { barStyle?: "PARTIAL" | "FULL"; disableClick?: boolean } = {},
) {
  const screen = await render(StatusBarCalendar, { data: [data, data, data], monitorTag: "t", ...props });
  const canvas = screen.getByLabelText("Status calendar showing 3-day uptime data").element() as HTMLCanvasElement;
  await expect.poll(() => canvas.width).toBeGreaterThan(300);
  return { screen, colors: () => colorsOf(canvas) };
}

function colorsOf(canvas: HTMLCanvasElement): string[] {
  const ratio = window.devicePixelRatio;
  const third = canvas.width / 3;
  // The bar is 40px tall and starts 4px down; leave one px at each edge for antialiasing
  const { data } = canvas
    .getContext("2d")!
    .getImageData(Math.ceil(third) + 2, 5 * ratio, Math.floor(third) - 4, 38 * ratio);
  const found = new Set<string>();
  for (let i = 0; i < data.length; i += 4) {
    found.add("#" + [data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join(""));
  }
  return [...found].sort();
}

const DAYS: [string, Partial<TimestampStatusCount>, string][] = [
  ["up only", { countOfUp: 1440 }, UP],
  ["1 minute down in 1440", { countOfUp: 1439, countOfDown: 1 }, DOWN],
  ["degraded only", { countOfDegraded: 1440 }, DEGRADED],
  ["maintenance plus up", { countOfUp: 1320, countOfMaintenance: 120 }, MAINTENANCE],
  ["down plus degraded plus maintenance", { countOfDown: 1, countOfDegraded: 700, countOfMaintenance: 739 }, DOWN],
  ["no data", {}, NO_DATA],
];

describe("StatusBarCalendar bar color", () => {
  afterEach(() => {
    delete page.data.barStyle;
  });

  it.each(DAYS)("paints a whole day in its worst status: %s", async (_name, counts, expected) => {
    const bar = await middleBarColors(day(counts), { barStyle: "FULL" });

    await expect.poll(bar.colors).toEqual([expected]);
  });

  it.each([
    ["nothing is stored", undefined],
    ["the stored value is unknown", "SOLID"],
    ["PARTIAL is stored", "PARTIAL"],
  ])("splits a day by share when %s", async (_name, stored) => {
    page.data.barStyle = stored;
    const bar = await middleBarColors(day({ countOfUp: 720, countOfDown: 720 }));

    await expect.poll(bar.colors).toEqual([UP, DOWN].sort());
  });

  it("keeps a day with no data gray when it is split by share", async () => {
    const bar = await middleBarColors(day({}));

    await expect.poll(bar.colors).toEqual([NO_DATA]);
  });

  it.each(DAYS.map(([name, counts]) => [name, counts] as const))(
    "records the worst status of a clicked day: %s",
    async (name, counts) => {
      const expected = {
        "up only": "UP",
        "1 minute down in 1440": "DOWN",
        "degraded only": "DEGRADED",
        "maintenance plus up": "MAINTENANCE",
        "down plus degraded plus maintenance": "DOWN",
        "no data": "NO_DATA",
      }[name];
      const bar = await middleBarColors(day(counts));
      const canvas = bar.screen.getByLabelText("Status calendar showing 3-day uptime data");

      await canvas.hover();
      await canvas.click();

      expect(trackEvent).toHaveBeenLastCalledWith(
        "status_calendar_day_opened",
        expect.objectContaining({ status: expected }),
      );
    },
  );

  it("follows the site setting, and lets the prop override it", async () => {
    page.data.barStyle = "FULL";
    const half = day({ countOfUp: 720, countOfDown: 720 });
    const bar = await middleBarColors(half);
    await expect.poll(bar.colors).toEqual([DOWN]);

    await bar.screen.rerender({ barStyle: "PARTIAL" });
    await expect.poll(bar.colors).toEqual([UP, DOWN].sort());
  });

  it.each([
    ["FULL", "text-down", [DOWN]],
    ["PARTIAL", "text-maintenance", [DOWN, MAINTENANCE].sort()],
  ] as const)("shows a down and maintenance day with %s: tooltip text %s", async (barStyle, textClass, barColors) => {
    const bar = await middleBarColors(day({ countOfDown: 10, countOfMaintenance: 10 }), {
      barStyle,
      disableClick: true,
    });
    await expect.poll(bar.colors).toEqual(barColors);

    await bar.screen.getByLabelText("Status calendar showing 3-day uptime data").hover();

    await expect.element(bar.screen.getByText("Partial System Outage")).toHaveClass(textClass);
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

describe("StatusBarCalendar dark mode colors", () => {
  const DARK = { UP: "#14532d", DOWN: "#7f1d1d", DEGRADED: "#713f12", MAINTENANCE: "#1e3a8a" };
  const lightSet = page.data.siteStatusColors;
  const CUSTOM_LIGHT = { UP: "#10b981", DOWN: "#dc2626", DEGRADED: "#ca8a04", MAINTENANCE: "#2563eb" };
  const STATUS_DAYS = [
    ["UP", day({ countOfUp: 10 }), UP, DARK.UP],
    ["DOWN", day({ countOfDown: 10 }), DOWN, DARK.DOWN],
    ["DEGRADED", day({ countOfDegraded: 10 }), DEGRADED, DARK.DEGRADED],
    ["MAINTENANCE", day({ countOfMaintenance: 10 }), MAINTENANCE, DARK.MAINTENANCE],
  ] as const;

  beforeEach(() => {
    page.data.siteStatusColorsDark = DARK;
  });
  afterEach(() => {
    delete page.data.siteStatusColorsDark;
    delete page.data.barStyle;
    page.data.siteStatusColors = lightSet;
    resetMode();
  });

  it.each(STATUS_DAYS)("paints a %s day with the light color in light mode", async (_name, counts, light) => {
    setMode("light");
    const bar = await middleBarColors(counts, { barStyle: "FULL" });

    await expect.poll(bar.colors).toEqual([light]);
  });

  it.each(STATUS_DAYS)("paints a %s day with the dark color in dark mode", async (_name, counts, _light, dark) => {
    setMode("dark");
    const bar = await middleBarColors(counts, { barStyle: "FULL" });

    await expect.poll(bar.colors).toEqual([dark]);
  });

  it("repaints the bars when the mode changes while they are shown", async () => {
    setMode("light");
    const bar = await middleBarColors(day({ countOfDown: 10 }), { barStyle: "FULL" });
    await expect.poll(bar.colors).toEqual([DOWN]);

    setMode("dark");
    await expect.poll(bar.colors).toEqual([DARK.DOWN]);
  });

  it("paints the light set in dark mode when no dark set is stored", async () => {
    delete page.data.siteStatusColorsDark;
    page.data.siteStatusColors = CUSTOM_LIGHT;
    setMode("dark");
    const bar = await middleBarColors(day({ countOfDown: 10 }), { barStyle: "FULL" });

    await expect.poll(bar.colors).toEqual([CUSTOM_LIGHT.DOWN]);
  });
});
