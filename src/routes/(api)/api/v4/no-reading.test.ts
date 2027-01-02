import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";
import type { RequestEvent } from "@sveltejs/kit";

// A check without a reading is stored as NULL, apart from a reading of 0.
// TEST_DATABASE_URL=postgresql://… or mysql://… runs this file on that engine instead of in-memory SQLite.
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock("$lib/server/db/db", async () => {
  const { default: DbImpl } = await import("$lib/server/db/dbimpl");
  if (process.env.TEST_DATABASE_URL) {
    const { default: knexOb } = await import("../../../../../knexfile");
    return { default: new DbImpl(knexOb) };
  }
  return {
    default: new DbImpl({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true }),
  };
});
vi.mock("$lib/server/cache/cache", () => ({
  getCache: async (_key: string, fetcher?: () => unknown) => (fetcher ? await fetcher() : null),
  setCache: async () => {},
  deleteCache: async () => {},
}));
vi.mock("$lib/server/queues/alertingQueue", () => ({ default: { push: vi.fn() } }));

import db from "$lib/server/db/db";
import { InsertMonitoringData } from "$lib/server/controllers/monitorsController";
import { UptimeCalculator } from "$lib/server/tool";
import * as monitorData from "./monitors/[monitor_tag]/data/+server";
import * as monitorDataPoint from "./monitors/[monitor_tag]/data/[timestamp]/+server";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const TAG = "no-reading";
const DAY = 1_699_920_000;
const at = (minute: number) => DAY + minute * 60;

// null is a check that failed, so it has no reading.
const insert = async (values: (number | null | undefined)[]) => {
  for (const [minute, latency] of values.entries()) {
    await InsertMonitoringData({
      monitor_tag: TAG,
      timestamp: at(minute),
      status: latency == null ? "DOWN" : "UP",
      latency,
      type: "REALTIME",
    });
  }
};
const stored = async () =>
  (await knex("monitoring_data").where("monitor_tag", TAG).orderBy("timestamp")).map((row) =>
    row.latency === null ? null : Number(row.latency),
  );
const day = async () => (await db.getStatusCountsByInterval(TAG, DAY, 86400, 1))[0];
const views = async (unit?: string) => {
  const display = unit === undefined ? null : { unit };
  const { avgLatency, minLatency, maxLatency } = UptimeCalculator([await day()], undefined, undefined, display);
  return { avgLatency, minLatency, maxLatency };
};

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (name: string) => name.slice("/migrations/".length),
      getMigration: async (name: string) => migrations[name],
    },
  });
}, 60_000);

beforeEach(async () => {
  await knex("monitoring_data").where("monitor_tag", TAG).del();
});

afterAll(async () => {
  await knex("monitoring_data").where("monitor_tag", TAG).del();
  await knex.destroy();
});

describe("a check without a reading", () => {
  it("is stored as NULL, and a reading of 0 as 0", async () => {
    await insert([null, undefined, Number.NaN, 0, -4.5]);

    expect(await stored()).toEqual([null, null, null, 0, -4.5]);
  });

  it("does not count in the average of a day", async () => {
    await insert([10, 20, null]);
    const expected = { avgLatency: 15, minLatency: 10, maxLatency: 20, latencyCount: 2, countOfDown: 1 };

    expect(await day()).toMatchObject(expected);
    expect((await db.getStatusCountsByIntervalGroupedByMonitor([TAG], DAY, 86400, 1))[0]).toMatchObject(expected);
    expect(await db.getStatusCountsForLastN(TAG, 3)).toMatchObject(expected);
  });

  it("leaves a day with no reading without a value", async () => {
    await insert([null, null]);

    expect((await day()).latencyCount).toBe(0);
    expect(await views("items")).toEqual({ avgLatency: "", minLatency: "", maxLatency: "" });
    expect(await views()).toEqual({ avgLatency: "", minLatency: "", maxLatency: "" });
  });

  it.each([
    [[0, 0, null], "0 items", "0 items", "0 items"],
    [[-4.5, -4.5, null], "-4.5 items", "-4.5 items", "-4.5 items"],
    [[-10, 0, 4], "-2 items", "-10 items", "4 items"],
  ])("shows the readings %j of a monitor with a unit", async (values, avgLatency, minLatency, maxLatency) => {
    await insert(values);

    expect(await views("items")).toEqual({ avgLatency, minLatency, maxLatency });
  });

  it("keeps a time of 0 or less hidden without a unit", async () => {
    await insert([0, 0, null]);

    expect(await views()).toEqual({ avgLatency: "", minLatency: "", maxLatency: "" });
  });

  it.each([
    ["a stored 0", 0],
    ["NULL", null],
  ])("counts as 0 in the latency alerts, stored as %s", async (_name, latency) => {
    await insert([latency, latency]);

    expect(await db.consecutivelyLatencyLessThan(TAG, 100, 2)).toBe(true);
    expect(await db.consecutivelyLatencyGreaterThan(TAG, 100, 2)).toBe(false);
    expect(await db.consecutivelyLatencyGreaterThan(TAG, -1, 2)).toBe(true);
  });

  it("is 0 in the /api/v4 responses", async () => {
    await insert([null]);
    const locals = { monitor: { tag: TAG } };

    const range = await monitorData.GET({
      locals,
      url: new URL(`http://localhost/?start_ts=${DAY}&end_ts=${at(1)}`),
    } as unknown as RequestEvent);
    const point = await monitorDataPoint.GET({ locals, params: { timestamp: String(DAY) } } as unknown as RequestEvent);

    expect((await range.json()).data[0].latency).toBe(0);
    expect((await point.json()).data.latency).toBe(0);
  });

  it.each([null, 0, 7])("carries the value %s of a manual write forward", async (latency) => {
    // Rows that a NONE monitor filled in after minute 0.
    await knex("monitoring_data").insert(
      [1, 2].map((minute) => ({ monitor_tag: TAG, timestamp: at(minute), status: "UP", type: "DEFAULT", latency: 1 })),
    );
    await insert([latency]);

    // A write of only the status keeps the value of the row.
    await db.updateMonitoringData(TAG, DAY, DAY, "DOWN", "MANUAL", 0, 0, true, ["status"]);

    const expected = latency ?? 0;
    expect(await stored()).toEqual([expected, expected, expected]);
  });
});
