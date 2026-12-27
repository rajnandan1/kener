import { describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/db/db", () => ({
  default: {
    getMonitors: vi.fn().mockResolvedValue([
      {
        tag: "temp",
        name: "temp",
        monitor_type: "PROMETHEUS",
        type_data: JSON.stringify({
          url: "http://prom.internal",
          query: "secret_query",
          headers: [{ key: "Authorization", value: "Bearer secret-header" }],
          proxy: "http://user:pass@proxy.internal:3128",
          display: { unit: "%", label: "Disk used" },
        }),
      },
    ]),
    getLatestMonitoringData: vi.fn().mockResolvedValue(undefined),
    getStatusCountsByInterval: vi.fn().mockResolvedValue([
      {
        ts: 1788780000 - 86400,
        countOfUp: 2,
        countOfDown: 0,
        countOfDegraded: 0,
        countOfMaintenance: 0,
        avgLatency: 93.456,
        latencyCount: 2,
        maxLatency: 95,
        minLatency: 91.5,
      },
    ]),
  },
}));

import type { APIServerRequest } from "$lib/server/types/api-server";
import get from "./get";

describe("GET /dashboard-apis/monitor-bar value display", () => {
  it("formats the values with the unit and sends no other type_data", async () => {
    const query = new URLSearchParams("tag=temp&days=1&endOfDayTodayAtTz=1788780000");
    const body = await (await get({ query } as APIServerRequest)).text();

    expect(JSON.parse(body)).toMatchObject({
      avgLatency: "93.46 %",
      maxLatency: "95 %",
      minLatency: "91.5 %",
      display: { unit: "%", label: "Disk used" },
    });
    for (const secret of ["prom.internal", "secret_query", "secret-header", "proxy.internal", "type_data"]) {
      expect(body).not.toContain(secret);
    }
  });
});
