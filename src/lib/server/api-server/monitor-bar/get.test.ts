import { describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/db/db", () => ({
  default: {
    getMonitors: vi.fn(),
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

import db from "$lib/server/db/db";
import type { APIServerRequest } from "$lib/server/types/api-server";
import get from "./get";

async function bar(monitor_type: string, settings: object) {
  vi.mocked(db.getMonitors).mockResolvedValueOnce([
    {
      tag: "temp",
      name: "temp",
      monitor_type,
      type_data: JSON.stringify({ url: "http://internal.example", headers: [{ key: "a", value: "secret-header" }] }),
      monitor_settings_json: JSON.stringify(settings),
    },
  ] as never);
  const query = new URLSearchParams("tag=temp&days=1&endOfDayTodayAtTz=1788780000");
  return (await get({ query } as APIServerRequest)).text();
}

describe("GET /dashboard-apis/monitor-bar value display", () => {
  it.each(["API", "GROUP", "PROMETHEUS"])("formats the values of a %s monitor with its unit", async (type) => {
    const body = await bar(type, { value_display: { unit: "items", label: "Queue length" } });

    expect(JSON.parse(body)).toMatchObject({
      avgLatency: "93.46 items",
      maxLatency: "95 items",
      minLatency: "91.5 items",
      display: { unit: "items", label: "Queue length" },
    });
  });

  it("keeps the time format with only a label", async () => {
    const body = await bar("API", { value_display: { label: "Response time" } });

    expect(JSON.parse(body)).toMatchObject({ avgLatency: "93ms", display: { label: "Response time" } });
  });

  it("sends the three display fields and nothing else of the settings or type_data", async () => {
    const body = await bar("API", {
      uptime_formula_numerator: "up",
      sharing_options: { showShareBadgeMonitor: false },
      value_display: { unit: "", decimals: 0, label: "Queue", note: "private-note" },
    });

    expect(JSON.parse(body).display).toEqual({ unit: "", decimals: 0, label: "Queue" });
    expect(JSON.parse(body).avgLatency).toBe("93");
    for (const hidden of ["private-note", "sharing_options", "uptime_formula", "internal.example", "secret-header"]) {
      expect(body).not.toContain(hidden);
    }
  });
});
