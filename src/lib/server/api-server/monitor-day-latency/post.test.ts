import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/db/db", () => ({
  default: {
    getMonitoringData: vi.fn(),
  },
}));

vi.mock("$lib/server/controllers/monitorsController", () => ({
  GetMonitorsParsed: vi.fn().mockResolvedValue([{ tag: "api" }]),
}));

vi.mock("$lib/server/controllers/userController", () => ({
  GetLoggedInSession: vi.fn().mockResolvedValue(null),
  CanSeeHiddenMonitors: vi.fn().mockResolvedValue(false),
}));

import db from "$lib/server/db/db";
import type { APIServerRequest } from "$lib/server/types/api-server";
import post from "./post";

const mockedRaw = vi.mocked(db.getMonitoringData);
const START = 1_788_739_200;

interface Point {
  timestamp: number;
  latency: number;
}

const minutes = (count: number, spikeAt?: number): Point[] =>
  Array.from({ length: count }, (_, i) => ({
    timestamp: START + i * 60,
    latency: i === spikeAt ? 2000 : 100 + ((i * 37) % 11),
  }));

const call = async (rows: Point[]) => {
  mockedRaw.mockResolvedValueOnce(rows as never);
  const req = {
    body: { tag: "api", startOfDayTodayAtTz: String(START), nowAtTz: String(START + 86400) },
    cookies: {},
  } as unknown as APIServerRequest;
  const res = await post(req);
  return (await res.json()) as { minutes: Point[] };
};

const expectStrictlyIncreasing = (points: Point[]) => {
  for (let i = 1; i < points.length; i++) {
    expect(points[i].timestamp).toBeGreaterThan(points[i - 1].timestamp);
  }
};

beforeEach(() => {
  mockedRaw.mockReset();
});

describe("POST /dashboard-apis/monitor-day-latency downsampling", () => {
  it.each([5, 1, 720, 1438])("keeps a 2000 ms spike at minute %i of a 1440-minute day", async (spikeMinute) => {
    const rows = minutes(1440, spikeMinute);
    const { minutes: out } = await call(rows);

    expect(out.some((p) => p.latency === 2000)).toBe(true);
    expect(out.find((p) => p.latency === 2000)?.timestamp).toBe(rows[spikeMinute].timestamp);
    expect(out).toHaveLength(100);
    expect(out[0].timestamp).toBe(rows[0].timestamp);
    expect(out[out.length - 1].timestamp).toBe(rows[1439].timestamp);
    expectStrictlyIncreasing(out);
  });

  it.each([1380, 1500])("returns 100 increasing points for a %i-minute day with a clock change", async (count) => {
    const rows = minutes(count);
    const { minutes: out } = await call(rows);

    expect(out).toHaveLength(100);
    expect(out[0].timestamp).toBe(rows[0].timestamp);
    expect(out[out.length - 1].timestamp).toBe(rows[count - 1].timestamp);
    expectStrictlyIncreasing(out);
  });

  it.each([1, 50, 100])("returns %i points unchanged when there are at most 100", async (count) => {
    const rows = minutes(count);
    const { minutes: out } = await call(rows);

    expect(out).toEqual(rows);
  });

  it("returns 100 increasing points when there are 101 points", async () => {
    const rows = minutes(101);
    const { minutes: out } = await call(rows);

    expect(out).toHaveLength(100);
    expect(out[0].timestamp).toBe(rows[0].timestamp);
    expect(out[out.length - 1].timestamp).toBe(rows[100].timestamp);
    expectStrictlyIncreasing(out);
  });
});
