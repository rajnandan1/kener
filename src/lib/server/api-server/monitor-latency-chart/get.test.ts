import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const rows = vi.hoisted(() => ({ monitor: {} as object, data: [] as object[] }));
vi.mock("$lib/server/db/db", () => ({
  default: { getMonitors: async () => [rows.monitor], getMonitoringData: async () => rows.data },
}));
vi.mock("$lib/server/controllers/userController", () => ({
  GetLoggedInSession: async () => null,
  CanSeeHiddenMonitors: async () => false,
}));

import type { APIServerRequest } from "$lib/server/types/api-server";
import { GetMinuteStartNowTimestampUTC } from "$lib/server/tool";
import get from "./get";

const lastMinute = async (values: (number | null)[], unit?: string) => {
  const timestamp = GetMinuteStartNowTimestampUTC() - 60;
  rows.monitor = { tag: "api", monitor_settings_json: unit ? JSON.stringify({ value_display: { unit } }) : null };
  rows.data = values.map((latency) => ({ timestamp, latency }));
  const res = await get({ query: new URLSearchParams("tag=api&range=1h"), cookies: {} } as APIServerRequest);
  const points = ((await res.json()) as { data: { avgLatency: number | null }[] }).data;
  return points[points.length - 1].avgLatency;
};

describe("GET /dashboard-apis/monitor-latency-chart average", () => {
  // The fixture and the handler must read the same minute.
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T12:00:30Z"));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("keeps the fraction of a value with a unit", async () => {
    expect(await lastMinute([-0.25, -0.25, null], "°C")).toBe(-0.25);
  });

  it("rounds a time to whole milliseconds", async () => {
    expect(await lastMinute([10, 11, 0, null])).toBe(11);
  });
});
