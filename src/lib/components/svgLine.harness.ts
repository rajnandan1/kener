// Test-only. getPointAtLength walks the whole path on every call, so the tests read the path data once.
export interface Point {
  x: number;
  y: number;
}

export type Cubic = [start: Point, control1: Point, control2: Point, end: Point];

function commandPoints(command: string, letter: "M" | "C", count: number): Point[] {
  const numbers = command.slice(1).split(",").map(Number);
  if (command[0] !== letter || numbers.length !== count * 2 || !numbers.every(Number.isFinite)) {
    throw new Error(`unexpected path command: "${command}"`);
  }
  return Array.from({ length: count }, (_, i) => ({ x: numbers[2 * i], y: numbers[2 * i + 1] }));
}

// An "e" is an exponent inside a number, not a command.
function parseLine(d: string): Cubic[] {
  const [move = "", ...curves] = d.match(/[a-df-z][^a-df-z]*/gi) ?? [];
  let [from] = commandPoints(move, "M", 1);
  if (curves.length === 0) throw new Error(`path draws no curve: "${d}"`);
  return curves.map((command): Cubic => {
    const [control1, control2, end] = commandPoints(command, "C", 3);
    const segment: Cubic = [from, control1, control2, end];
    from = end;
    return segment;
  });
}

export function drawnLine(): Cubic[] {
  return parseLine(document.querySelector("path.stroke-1")?.getAttribute("d") ?? "");
}

export function anchorPoints(segments: Cubic[]): Point[] {
  return [segments[0][0], ...segments.map((segment) => segment[3])];
}

export function curvePoints(segments: Cubic[], steps = 50): Point[] {
  return segments.flatMap(([a, b, c, d]) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const u = 1 - t;
      const at = (axis: keyof Point) =>
        u * u * u * a[axis] + 3 * u * u * t * b[axis] + 3 * u * t * t * c[axis] + t * t * t * d[axis];
      return { x: at("x"), y: at("y") };
    }),
  );
}

// Largest distance the line falls behind the furthest-right point it has reached so far.
export function largestBackwardPx(points: Point[]): number {
  let furthest = -Infinity;
  let largest = 0;
  for (const p of points) {
    furthest = Math.max(furthest, p.x);
    largest = Math.max(largest, furthest - p.x);
  }
  return largest;
}
