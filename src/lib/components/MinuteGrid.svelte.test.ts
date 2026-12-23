import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { timezone } from "$lib/stores/timezone";
import { page } from "$app/state";
import { resetMode, setMode } from "mode-watcher";
import MinuteGrid from "./MinuteGrid.harness.svelte";

beforeEach(() => {
  timezone.init();
  timezone.setTimezone("America/New_York");
});
afterEach(() => {
  timezone.setTimezone("UTC");
  vi.restoreAllMocks();
});

it.each([
  { start: "2026-03-08T00:00:00-05:00", count: 1380 },
  { start: "2026-03-09T00:00:00-04:00", count: 1440 },
  { start: "2026-11-01T00:00:00-04:00", count: 1500 },
])("draws all $count minutes of the day that starts at $start inside the canvas", async ({ start, count }) => {
  const fillRect = vi.spyOn(CanvasRenderingContext2D.prototype, "fillRect");
  const minutes = Array.from({ length: count }, (_, i) => ({
    timestamp: Date.parse(start) / 1000 + i * 60,
    status: "UP",
  }));
  const screen = await render(MinuteGrid, { minutes, uptime: "100" });
  await vi.waitFor(() => expect(fillRect.mock.calls.length).toBeGreaterThanOrEqual(count));

  const { clientWidth, clientHeight } = screen.container.querySelector("canvas")!;
  const squares = fillRect.mock.calls.slice(-count);
  expect(new Set(squares.map(([x, y]) => `${x},${y}`)).size).toBe(count);
  expect(Math.max(...squares.map(([x, , width]) => x + width))).toBeLessThanOrEqual(clientWidth);
  expect(Math.max(...squares.map(([, y, , height]) => y + height))).toBeLessThanOrEqual(clientHeight);
});

describe("MinuteGrid dark mode colors", () => {
  const LIGHT = { UP: "#22c55e", DOWN: "#ef4444", DEGRADED: "#eab308", MAINTENANCE: "#3b82f6" };
  const DARK = { UP: "#14532d", DOWN: "#7f1d1d", DEGRADED: "#713f12", MAINTENANCE: "#1e3a8a" };
  const CUSTOM_LIGHT = { UP: "#10b981", DOWN: "#dc2626", DEGRADED: "#ca8a04", MAINTENANCE: "#2563eb" };
  const lightSet = page.data.siteStatusColors;
  const START = Date.parse("2026-03-09T00:00:00-04:00") / 1000;
  const minutesOf = (status: string) => Array.from({ length: 60 }, (_, i) => ({ timestamp: START + i * 60, status }));

  // Fill colors of every fillRect call, in draw order
  function recordFills() {
    const fills: string[] = [];
    vi.spyOn(CanvasRenderingContext2D.prototype, "fillRect").mockImplementation(function (
      this: CanvasRenderingContext2D,
    ) {
      fills.push(String(this.fillStyle));
    });
    return fills;
  }

  beforeEach(() => {
    page.data.siteStatusColorsDark = DARK;
  });
  afterEach(() => {
    delete page.data.siteStatusColorsDark;
    page.data.siteStatusColors = lightSet;
    resetMode();
  });

  it.each(["UP", "DOWN", "DEGRADED", "MAINTENANCE"] as const)(
    "draws %s in the light set in light mode",
    async (status) => {
      setMode("light");
      const fills = recordFills();
      await render(MinuteGrid, { minutes: minutesOf(status), uptime: "100" });

      await vi.waitFor(() => expect(new Set(fills.slice(-60))).toEqual(new Set([LIGHT[status]])));
    },
  );

  it.each(["UP", "DOWN", "DEGRADED", "MAINTENANCE"] as const)(
    "draws %s in the dark set in dark mode",
    async (status) => {
      setMode("dark");
      const fills = recordFills();
      await render(MinuteGrid, { minutes: minutesOf(status), uptime: "100" });

      await vi.waitFor(() => expect(new Set(fills.slice(-60))).toEqual(new Set([DARK[status]])));
    },
  );

  it("repaints the squares when the mode changes while they are shown", async () => {
    setMode("light");
    const fills = recordFills();
    await render(MinuteGrid, { minutes: minutesOf("DOWN"), uptime: "100" });
    await vi.waitFor(() => expect(new Set(fills.slice(-60))).toEqual(new Set([LIGHT.DOWN])));

    setMode("dark");
    await vi.waitFor(() => expect(new Set(fills.slice(-60))).toEqual(new Set([DARK.DOWN])));
  });

  it("paints the light set in dark mode when no dark set is stored", async () => {
    delete page.data.siteStatusColorsDark;
    page.data.siteStatusColors = CUSTOM_LIGHT;
    setMode("dark");
    const fills = recordFills();
    await render(MinuteGrid, { minutes: minutesOf("DOWN"), uptime: "100" });

    await vi.waitFor(() => expect(new Set(fills.slice(-60))).toEqual(new Set([CUSTOM_LIGHT.DOWN])));
  });
});
