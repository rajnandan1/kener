import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { timezone } from "$lib/stores/timezone";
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
