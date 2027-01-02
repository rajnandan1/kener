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
import { GetMonitorsParsed } from "$lib/server/controllers/monitorsController";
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

  it("picks the same minutes for noisy data, so the next-bucket average is checked", async () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const rows = Array.from({ length: 1440 }, (_, i) => ({
      timestamp: START + i * 60,
      latency: 50 + Math.floor(rnd() * 500),
    }));
    const { minutes: out } = await call(rows);

    expect(out.map((p) => (p.timestamp - START) / 60)).toEqual([
      0, 12, 15, 32, 46, 72, 81, 90, 104, 120, 135, 150, 164, 178, 192, 213, 228, 238, 259, 266, 288, 297, 313, 323,
      348, 357, 369, 385, 399, 424, 426, 443, 457, 477, 486, 505, 522, 538, 548, 563, 573, 597, 604, 627, 635, 653, 668,
      677, 701, 707, 726, 739, 753, 771, 780, 793, 811, 829, 846, 854, 874, 882, 902, 911, 939, 942, 963, 970, 984, 999,
      1017, 1031, 1044, 1064, 1074, 1090, 1104, 1121, 1130, 1145, 1169, 1182, 1193, 1206, 1218, 1235, 1254, 1266, 1279,
      1305, 1313, 1323, 1346, 1351, 1376, 1384, 1397, 1419, 1424, 1439,
    ]);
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

  it.each([101, 103, 110, 200, 1440])("keeps the next-to-last reading of a %i-minute day", async (count) => {
    const rows = minutes(count, count - 2);
    const { minutes: out } = await call(rows);

    expect(out).toHaveLength(100);
    expect(out.some((p) => p.latency === 2000 && p.timestamp === rows[count - 2].timestamp)).toBe(true);
    expectStrictlyIncreasing(out);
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

describe("POST /dashboard-apis/monitor-day-latency value display", () => {
  const typeData = {
    url: "http://prom.internal",
    query: "secret_query",
    headers: [{ key: "Authorization", value: "Bearer secret-header" }],
    proxy: "http://user:pass@proxy.internal:3128",
  };
  const settings = { value_display: { unit: "°C", decimals: 1 } };
  const day = async (latencies: (number | null)[], monitorSettings: unknown = settings) => {
    vi.mocked(GetMonitorsParsed).mockResolvedValueOnce([
      { tag: "api", monitor_type: "PROMETHEUS", type_data: typeData, monitor_settings_json: monitorSettings },
    ] as never);
    return call(latencies.map((latency, i) => ({ timestamp: START + i * 60, latency: latency as number })));
  };

  it("formats the values with the unit and sends no type_data", async () => {
    const body = await day([16, null, 18]);

    expect(body).toMatchObject({ avgLatency: "17.0 °C", minLatency: "16.0 °C", maxLatency: "18.0 °C" });
    for (const secret of ["prom.internal", "secret_query", "secret-header", "proxy.internal"]) {
      expect(JSON.stringify(body)).not.toContain(secret);
    }
  });

  it("shows nothing, not 0, for a day with no reading", async () => {
    expect(await day([null, null])).toMatchObject({ minutes: [], avgLatency: "", minLatency: "", maxLatency: "" });
  });

  it("shows readings of 0 and below with a unit", async () => {
    expect(await day([0, 0])).toMatchObject({ avgLatency: "0.0 °C", minLatency: "0.0 °C", maxLatency: "0.0 °C" });
    expect(await day([-4.5, -10])).toMatchObject({
      avgLatency: "-7.3 °C",
      minLatency: "-10.0 °C",
      maxLatency: "-4.5 °C",
    });
  });

  it("hides 0 without a unit", async () => {
    const body = await day([0, 0], {});

    expect(body).toMatchObject({ minutes: [], avgLatency: "", minLatency: "", maxLatency: "" });
  });
});
