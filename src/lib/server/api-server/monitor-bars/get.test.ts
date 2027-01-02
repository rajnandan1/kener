import { beforeEach, describe, expect, it, vi } from "vitest";
import Knex from "knex";
import { MonitoringRepository } from "$lib/server/db/repositories/monitoring";

vi.mock("$lib/server/db/db", () => ({
  default: {
    getMonitors: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("$lib/server/controllers/monitorsController", () => ({
  GetLatestMonitoringDataAllActive: vi.fn().mockResolvedValue([]),
  GetStatusCountsByIntervalGroupedByMonitor: vi.fn().mockResolvedValue([]),
}));

vi.mock("$lib/server/controllers/userController", () => ({
  GetLoggedInSession: vi.fn().mockResolvedValue(null),
  CanSeeHiddenMonitors: vi.fn().mockResolvedValue(false),
}));

import {
  GetLatestMonitoringDataAllActive,
  GetStatusCountsByIntervalGroupedByMonitor,
} from "$lib/server/controllers/monitorsController";
import db from "$lib/server/db/db";
import type { APIServerRequest } from "$lib/server/types/api-server";
import get from "./get";

const mockedCounts = vi.mocked(GetStatusCountsByIntervalGroupedByMonitor);

const request = (query: string) => ({ query: new URLSearchParams(query) }) as APIServerRequest;

beforeEach(() => {
  mockedCounts.mockClear();
});

describe("GET /dashboard-apis/monitor-bars query parsing", () => {
  it("passes a valid endOfDayTodayAtTz and days through", async () => {
    const res = await get(request("tags=a,b&days=30&endOfDayTodayAtTz=1788780000"));
    expect(res.status).toBe(200);
    expect(mockedCounts).toHaveBeenCalledWith(["a", "b"], 1788780000 - 30 * 86400, 86400, 30);
  });

  it.each(["NaN", "abc", "", "30abc", "1.5", "9".repeat(21)])(
    "falls back instead of querying with NaN when endOfDayTodayAtTz=%j",
    async (value) => {
      const res = await get(request(`tags=a&days=90&endOfDayTodayAtTz=${value}`));
      expect(res.status).toBe(200);
      const [, startTime, , days] = mockedCounts.mock.calls[0];
      expect(Number.isFinite(startTime)).toBe(true);
      // The fallback is the current time, not a prefix like 30 or 1.
      expect(startTime).toBeGreaterThan(1_000_000_000);
      expect(days).toBe(90);
    },
  );

  it.each(["abc", "30abc", "1.5", "9".repeat(21)])("falls back to the default days when days=%j", async (value) => {
    const res = await get(request(`tags=a&days=${value}&endOfDayTodayAtTz=1788780000`));
    expect(res.status).toBe(200);
    expect(mockedCounts).toHaveBeenCalledWith(["a"], 1788780000 - 90 * 86400, 86400, 90);
  });

  it("asks once per run of equal days, and once when no clock change is in the window", async () => {
    const end = Date.parse("2026-03-10T00:00:00-04:00") / 1000;
    await get(request(`tags=a&days=5&endOfDayTodayAtTz=${end}&timezone=America/New_York`));
    expect(mockedCounts.mock.calls).toEqual([
      [["a"], Date.parse("2026-03-05T00:00:00-05:00") / 1000, 86400, 3],
      [["a"], Date.parse("2026-03-08T00:00:00-05:00") / 1000, 82800, 1],
      [["a"], Date.parse("2026-03-09T00:00:00-04:00") / 1000, 86400, 1],
    ]);

    mockedCounts.mockClear();
    await get(request(`tags=a&days=90&endOfDayTodayAtTz=${end}&timezone=Asia/Tokyo`));
    expect(mockedCounts).toHaveBeenCalledTimes(1);
  });

  it("accepts integer params surrounded by whitespace", async () => {
    const res = await get(request("tags=a&days=%2030%20&endOfDayTodayAtTz=%201788780000%20"));
    expect(res.status).toBe(200);
    expect(mockedCounts).toHaveBeenCalledWith(["a"], 1788780000 - 30 * 86400, 86400, 30);
  });
});

describe("GET /dashboard-apis/monitor-bars value display", () => {
  const prometheus = (tag: string, display?: object) => ({
    tag,
    name: tag,
    monitor_type: "PROMETHEUS",
    monitor_settings_json: display ? JSON.stringify({ value_display: display }) : null,
    type_data: JSON.stringify({
      url: "http://prom.internal",
      query: "secret_query",
      headers: [{ key: "Authorization", value: "Bearer secret-header" }],
      proxy: "http://user:pass@proxy.internal:3128",
    }),
  });

  it("formats the values with the unit and sends no other type_data", async () => {
    vi.mocked(db.getMonitors).mockResolvedValueOnce([
      prometheus("temp", { unit: "°C", decimals: 1, label: "Inlet" }),
      prometheus("plain"),
    ] as never);
    const day = { ts: 1788780000 - 86400, countOfUp: 2, countOfDown: 0, countOfDegraded: 0, countOfMaintenance: 0 };
    const values = { avgLatency: 17.3, latencyCount: 2, maxLatency: 1500, minLatency: 16 };
    mockedCounts.mockResolvedValueOnce([
      { monitor_tag: "temp", ...day, ...values },
      { monitor_tag: "plain", ...day, ...values },
    ]);

    const body = await (await get(request("tags=temp,plain&days=1&endOfDayTodayAtTz=1788780000"))).text();
    const { temp, plain } = JSON.parse(body).data;

    expect(temp).toMatchObject({ avgLatency: "17.3 °C", maxLatency: "1500.0 °C", minLatency: "16.0 °C" });
    expect(temp.display).toEqual({ unit: "°C", decimals: 1, label: "Inlet" });
    expect(plain).toMatchObject({ avgLatency: "17ms", maxLatency: "1.50s", minLatency: "16ms", display: null });
    for (const secret of ["prom.internal", "secret_query", "secret-header", "proxy.internal", "type_data"]) {
      expect(body).not.toContain(secret);
    }
  });
});

describe("GET /dashboard-apis/monitor-bars current value", () => {
  it.each([
    ["a time", 42, undefined, "42ms"],
    ["no reading", null, undefined, ""],
    ["0 without a unit", 0, undefined, ""],
    ["0 with a unit", 0, { unit: "°C" }, "0 °C"],
    ["a reading with a unit", 17.25, { unit: "°C", decimals: 1 }, "17.3 °C"],
    ["no reading with a unit", null, { unit: "°C" }, ""],
  ])("formats the latest check like the average: %s", async (_, latency, display, text) => {
    vi.mocked(db.getMonitors).mockResolvedValueOnce([
      {
        tag: "a",
        name: "a",
        monitor_type: "API",
        monitor_settings_json: display ? JSON.stringify({ value_display: display }) : null,
      },
    ] as never);
    vi.mocked(GetLatestMonitoringDataAllActive).mockResolvedValueOnce([
      { monitor_tag: "a", status: "UP", latency },
    ] as never);

    const body = await (await get(request("tags=a&days=1"))).json();

    expect(body.data.a.currentLatency).toBe(text);
  });
});

describe("GET /dashboard-apis/monitor-bars after a heartbeat", () => {
  it("keeps the value of the newest check and shows the heartbeat's status", async () => {
    const knex = Knex({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true });
    await knex.schema.createTable("monitoring_data", (table) => {
      table.string("monitor_tag");
      table.integer("timestamp");
      table.string("status");
      table.float("latency");
      table.string("type");
    });
    await knex("monitoring_data").insert([
      { monitor_tag: "hb", timestamp: 60, status: "DOWN", latency: 42000, type: "REALTIME" },
      { monitor_tag: "hb", timestamp: 61, status: "UP", latency: null, type: "SIGNAL" },
    ]);
    vi.mocked(db.getMonitors).mockResolvedValueOnce([
      { tag: "hb", name: "hb", monitor_type: "HEARTBEAT", monitor_settings_json: null },
    ] as never);
    vi.mocked(GetLatestMonitoringDataAllActive).mockImplementationOnce((tags) =>
      new MonitoringRepository(knex).getLatestMonitoringDataAllActive(tags),
    );

    const body = await (await get(request("tags=hb&days=1"))).json();

    expect(body.data.hb).toMatchObject({ currentStatus: "UP", currentLatency: "42.00s" });
    await knex.destroy();
  });
});
