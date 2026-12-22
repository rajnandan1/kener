import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { page } from "$app/state";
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

const UP = "#22c55e";
const DOWN = "#ef4444";
const DEGRADED = "#eab308";
const MAINTENANCE = "#3b82f6";
const NO_DATA = "#e4e4e7";

// Every colour inside the middle one of three bars, which has square corners in the joined layout
async function middleBarColours(
  data: TimestampStatusCount,
  props: { barStyle?: "PARTIAL" | "FULL"; disableClick?: boolean } = {},
) {
  const screen = await render(StatusBarCalendar, { data: [data, data, data], monitorTag: "t", ...props });
  const canvas = screen.getByLabelText("Status calendar showing 3-day uptime data").element() as HTMLCanvasElement;
  await expect.poll(() => canvas.width).toBeGreaterThan(300);
  return { screen, colours: () => coloursOf(canvas) };
}

function coloursOf(canvas: HTMLCanvasElement): string[] {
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

describe("StatusBarCalendar bar colour", () => {
  afterEach(() => {
    delete page.data.barStyle;
  });

  it.each(DAYS)("paints a whole day in its worst status: %s", async (_name, counts, expected) => {
    const bar = await middleBarColours(day(counts), { barStyle: "FULL" });

    await expect.poll(bar.colours).toEqual([expected]);
  });

  it.each([
    ["nothing is stored", undefined],
    ["the stored value is unknown", "SOLID"],
    ["PARTIAL is stored", "PARTIAL"],
  ])("splits a day by share when %s", async (_name, stored) => {
    page.data.barStyle = stored;
    const bar = await middleBarColours(day({ countOfUp: 720, countOfDown: 720 }));

    await expect.poll(bar.colours).toEqual([UP, DOWN].sort());
  });

  it("keeps a day with no data grey when it is split by share", async () => {
    const bar = await middleBarColours(day({}));

    await expect.poll(bar.colours).toEqual([NO_DATA]);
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
      const bar = await middleBarColours(day(counts));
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
    const bar = await middleBarColours(half);
    await expect.poll(bar.colours).toEqual([DOWN]);

    await bar.screen.rerender({ barStyle: "PARTIAL" });
    await expect.poll(bar.colours).toEqual([UP, DOWN].sort());
  });

  it.each([
    ["FULL", "text-down", [DOWN]],
    ["PARTIAL", "text-maintenance", [DOWN, MAINTENANCE].sort()],
  ] as const)("shows a down and maintenance day with %s: tooltip text %s", async (barStyle, textClass, barColours) => {
    const bar = await middleBarColours(day({ countOfDown: 10, countOfMaintenance: 10 }), {
      barStyle,
      disableClick: true,
    });
    await expect.poll(bar.colours).toEqual(barColours);

    await bar.screen.getByLabelText("Status calendar showing 3-day uptime data").hover();

    await expect.element(bar.screen.getByText("Partial System Outage")).toHaveClass(textClass);
  });
});
