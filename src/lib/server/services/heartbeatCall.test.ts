import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { HeartbeatMonitor, HeartbeatMonitorTypeData } from "../types/monitor";

const { cached, stored } = vi.hoisted(() => ({ cached: vi.fn(), stored: vi.fn() }));
vi.mock("../cache/setGet.js", () => ({ GetLastHeartbeat: cached, AddSearchedHeartbeat: async () => {} }));
vi.mock("../controllers/monitorsController.js", () => ({ GetLastHeartbeat: stored }));

import HeartbeatCall from "./heartbeatCall";

const NOW = new Date("2026-01-01T12:00:00Z");

async function check(option: Record<string, unknown>, minutesAgo: number | null) {
  cached.mockResolvedValue(minutesAgo === null ? null : { timestamp: NOW.getTime() - minutesAgo * 60_000 });
  stored.mockResolvedValue(undefined);
  const type_data = { degradedRemainingMinutes: 5, downRemainingMinutes: 10, ...option } as HeartbeatMonitorTypeData;
  return new HeartbeatCall({ tag: "hb", type_data } as HeartbeatMonitor).execute();
}

const result = (status: string, minutesAgo: number, late?: number) => ({
  status,
  latency: minutesAgo * 60_000,
  type: "REALTIME",
  ...(late && { error_message: `No heartbeat received in the last ${late} minutes` }),
});
const never = { status: "NO_DATA", latency: null, type: "REALTIME", error_message: "No heartbeat received yet" };

beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterAll(() => {
  vi.useRealTimers();
});

describe("HeartbeatCall.execute with thresholds of 5 and 10 minutes", () => {
  it("keeps a reading of 0 for a heartbeat of this moment", async () => {
    expect(await check({}, 0)).toEqual(result("UP", 0));
  });

  it.each([
    ["missing", {}],
    ["false", { disableDegraded: false }],
    ['the string "false"', { disableDegraded: "false" }],
  ])("is DEGRADED between the two thresholds when disableDegraded is %s", async (_name, option) => {
    expect(await check(option, 4)).toEqual(result("UP", 4));
    expect(await check(option, 6)).toEqual(result("DEGRADED", 6, 5));
    expect(await check(option, 10)).toEqual(result("DEGRADED", 10, 5));
    expect(await check(option, 11)).toEqual(result("DOWN", 11, 10));
    expect(await check(option, null)).toEqual(never);
  });

  it("goes from UP straight to DOWN when disableDegraded is true", async () => {
    const option = { disableDegraded: true };
    expect(await check(option, 4)).toEqual(result("UP", 4));
    expect(await check(option, 6)).toEqual(result("UP", 6));
    expect(await check(option, 10)).toEqual(result("UP", 10));
    expect(await check(option, 11)).toEqual(result("DOWN", 11, 10));
    expect(await check(option, null)).toEqual(never);
  });
});
