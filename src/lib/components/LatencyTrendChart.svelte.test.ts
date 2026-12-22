import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import LatencyTrendChart from "./LatencyTrendChart.svelte";

const T0 = Date.UTC(2026, 0, 15, 0, 0);
const MINUTE = 60_000;
const TIMEOUT_MS = 60_000;

// Two dense runs of 1-minute points with a 3-hour gap, swinging between low and high values.
const data = [
  ...Array.from({ length: 30 }, (_, i) => ({ date: new Date(T0 + i * MINUTE), value: i % 2 ? 280 : 5 })),
  ...Array.from({ length: 30 }, (_, i) => ({ date: new Date(T0 + 180 * MINUTE + i * MINUTE), value: i % 2 ? 280 : 5 })),
];

const STEP_PX = 0.1;
const BACKWARD_TOLERANCE_PX = 0.01;

function drawnLine(): SVGPathElement {
  const el = document.querySelector<SVGPathElement>("path.stroke-1");
  if (!el) throw new Error("line path not rendered");
  return el;
}

function sampleLine(el: SVGPathElement, step: number): DOMPoint[] {
  const total = el.getTotalLength();
  const steps = Math.ceil(total / step);
  return Array.from({ length: steps + 1 }, (_, i) => el.getPointAtLength((total * i) / steps));
}

// Pixel position of a data point, from the line's own first and last points (both sit on data points).
function expectedPixel(d: { date: Date; value: number }, first: DOMPoint, last: DOMPoint) {
  const t0 = data[0].date.getTime();
  const tn = data[data.length - 1].date.getTime();
  const v0 = data[0].value;
  const vn = data[data.length - 1].value;
  return {
    x: first.x + ((last.x - first.x) * (d.date.getTime() - t0)) / (tn - t0),
    y: first.y + ((last.y - first.y) * (d.value - v0)) / (vn - v0),
  };
}

describe("LatencyTrendChart", () => {
  it(
    "draws the line so x never moves backwards in time",
    async () => {
      await render(LatencyTrendChart, { data });
      const points = sampleLine(drawnLine(), STEP_PX);
      let backwardSteps = 0;
      let largestBackwardPx = 0;
      for (let i = 1; i < points.length; i++) {
        const back = points[i - 1].x - points[i].x;
        if (back > BACKWARD_TOLERANCE_PX) backwardSteps++;
        largestBackwardPx = Math.max(largestBackwardPx, back);
      }
      expect({ backwardSteps, largestBackwardPx: Number(largestBackwardPx.toFixed(3)) }).toEqual({
        backwardSteps: 0,
        largestBackwardPx: 0,
      });
    },
    TIMEOUT_MS,
  );

  it(
    "draws every data point and no extra point",
    async () => {
      await render(LatencyTrendChart, { data });
      const el = drawnLine();
      const curves = (el.getAttribute("d") ?? "").split("C").length - 1;
      expect(curves + 1).toBe(data.length);

      const points = sampleLine(el, 0.25);
      const first = points[0];
      const last = points[points.length - 1];
      for (const d of data) {
        const want = expectedPixel(d, first, last);
        const nearest = Math.min(...points.map((p) => Math.hypot(p.x - want.x, p.y - want.y)));
        expect(nearest).toBeLessThanOrEqual(0.5);
      }
    },
    TIMEOUT_MS,
  );

  it(
    "keeps the line between the lowest and highest data value",
    async () => {
      await render(LatencyTrendChart, { data });
      const points = sampleLine(drawnLine(), 0.25);
      const first = points[0];
      const last = points[points.length - 1];
      const top = expectedPixel({ date: data[0].date, value: Math.max(...data.map((d) => d.value)) }, first, last).y;
      const bottom = expectedPixel({ date: data[0].date, value: Math.min(...data.map((d) => d.value)) }, first, last).y;
      const highest = Math.min(top, bottom);
      const lowest = Math.max(top, bottom);
      const overshootPx = Math.max(0, ...points.map((p) => Math.max(highest - p.y, p.y - lowest)));
      expect(Number(overshootPx.toFixed(3))).toBeLessThanOrEqual(0.5);
    },
    TIMEOUT_MS,
  );
});
