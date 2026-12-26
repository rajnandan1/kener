import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import LatencyTrendChart from "./LatencyTrendChart.svelte";
import { anchorPoints, curvePoints, drawnLine, largestBackwardPx } from "./svgLine.harness";

const T0 = Date.UTC(2026, 0, 15, 0, 0);
const MINUTE = 60_000;
const MAX_BACKWARD_PX = 0.05;
const MIN_RISE_PX = 10;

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
const data = [
  ...Array.from({ length: 12 }, (_, cycle) =>
    CYCLE.map(([minute, value]) => ({ date: new Date(T0 + (cycle * 120 + minute) * MINUTE), value })),
  ).flat(),
  { date: new Date(T0 + 1439 * MINUTE), value: 300 },
];

describe("LatencyTrendChart", () => {
  it("draws the line so it never falls back in time", async () => {
    await render(LatencyTrendChart, { data });
    expect(largestBackwardPx(curvePoints(drawnLine()))).toBeLessThanOrEqual(MAX_BACKWARD_PX);
  });

  it("draws every data point and no extra point", async () => {
    await render(LatencyTrendChart, { data });
    const anchors = anchorPoints(drawnLine());
    expect(anchors.length).toBe(data.length);

    // Linear scales taken from the first and last anchor, which are the first and last data points.
    const first = anchors[0];
    const last = anchors[anchors.length - 1];
    const t0 = data[0].date.getTime();
    const tn = data[data.length - 1].date.getTime();
    const v0 = data[0].value;
    const vn = data[data.length - 1].value;
    data.forEach((d, i) => {
      const x = first.x + ((last.x - first.x) * (d.date.getTime() - t0)) / (tn - t0);
      const y = first.y + ((last.y - first.y) * (d.value - v0)) / (vn - v0);
      expect(Math.hypot(anchors[i].x - x, anchors[i].y - y)).toBeLessThanOrEqual(0.5);
    });
  });

  it("draws a higher value higher up", async () => {
    await render(LatencyTrendChart, { data });
    const anchors = anchorPoints(drawnLine());
    const at = (value: number) => anchors[data.findIndex((d) => d.value === value)];
    expect(at(100).y - anchors[anchors.length - 1].y).toBeGreaterThan(MIN_RISE_PX);
    expect(at(100).y - at(900).y).toBeGreaterThan(4 * MIN_RISE_PX);
  });

  it("keeps the line between the lowest and highest data value", async () => {
    await render(LatencyTrendChart, { data });
    const segments = drawnLine();
    const heights = anchorPoints(segments).map((p) => p.y);
    const highest = Math.min(...heights);
    const lowest = Math.max(...heights);
    const overshootPx = Math.max(0, ...curvePoints(segments).map((p) => Math.max(highest - p.y, p.y - lowest)));
    expect(overshootPx).toBeLessThanOrEqual(0.5);
  });
});
