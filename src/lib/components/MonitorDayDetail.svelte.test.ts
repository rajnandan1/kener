import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import MonitorDayDetail from "./MonitorDayDetail.harness.svelte";
import { curvePoints, drawnLine, largestBackwardPx } from "./svgLine.harness";

const DAY_START = Date.UTC(2026, 0, 15, 0, 0) / 1000;
const MAX_BACKWARD_PX = 0.05;

// One 2-hour cycle: a flat run, a one-minute jump up, a flat run, a one-minute jump down.
const CYCLE: Array<[number, number]> = [
  [0, 100],
  [28, 100],
  [29, 900],
  [57, 100],
  [58, 100],
  [86, 100],
  [87, 700],
  [115, 100],
];

// Twelve cycles cover the day. The last point is 300 so the first and last values differ.
const points: Array<[number, number]> = [
  ...Array.from({ length: 12 }, (_, cycle) =>
    CYCLE.map(([minute, value]): [number, number] => [cycle * 120 + minute, value]),
  ).flat(),
  [1439, 300],
];

const latencyMinutes = points.map(([minute, latency]) => ({ timestamp: DAY_START + minute * 60, latency }));

function mockDayApis() {
  const json = (body: unknown) => ({ ok: true, json: async () => body });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.includes("monitor-day-latency")) return json({ minutes: latencyMinutes, avgLatency: "150ms" });
      if (url.includes("monitor-day-status")) return json({ minutes: [], uptime: "100" });
      if (url.includes("monitor-day-incidents")) return json({ incidents: [] });
      if (url.includes("monitor-day-maintenances")) return json({ maintenances: [] });
      return json({});
    }),
  );
}

describe("MonitorDayDetail", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("draws the day's latency line so it never falls back in time", async () => {
    mockDayApis();
    const screen = await render(MonitorDayDetail, {
      open: true,
      monitorTag: "earth",
      selectedDay: { timestamp: DAY_START, end: DAY_START + 86400, status: "UP" },
    });
    await screen.getByRole("tab", { name: "Latency" }).click();

    await expect
      .poll(() => {
        const el = document.querySelector<SVGPathElement>("path.stroke-1");
        return el && !(el.getAttribute("d") ?? "").includes("NaN") ? el.getTotalLength() : 0;
      })
      .toBeGreaterThan(0);
    expect(largestBackwardPx(curvePoints(drawnLine()))).toBeLessThanOrEqual(MAX_BACKWARD_PX);
  });
});
