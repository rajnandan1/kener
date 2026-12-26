import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";

// TEST_DATABASE_URL=postgresql://… or mysql://… runs this file on that engine instead of in-memory SQLite.
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock("$lib/server/db/db", async () => {
  const { default: DbImpl } = await import("$lib/server/db/dbimpl");
  if (process.env.TEST_DATABASE_URL) {
    const { default: knexOb } = await import("../../../../knexfile");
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
vi.mock("$lib/server/queues/subscriberQueue", () => ({ default: { push: vi.fn() } }));
// Runs each job at once, without Redis.
vi.mock("$lib/server/queues/q", () => {
  let processor: (job: unknown) => Promise<unknown>;
  return {
    default: {
      createQueue: () => ({ add: async (_name: string, data: unknown) => await processor({ data }) }),
      createWorker: (_queue: unknown, run: typeof processor) => {
        processor = run;
        return { on: () => {}, close: async () => {} };
      },
    },
  };
});

import db from "$lib/server/db/db";
import { CreateMonitorAlertConfig } from "$lib/server/controllers/monitorAlertConfigController";
import alertingQueue from "./alertingQueue";
import { seed as seedSiteData } from "../../../../seeds/site_data";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const TAG = "api";
let minute = 0;

/** Stores one result per minute and evaluates the alerts after each one, like monitorResponseQueue. */
const check = async (...statuses: string[]) => {
  for (const status of statuses) {
    minute += 60;
    await knex("monitoring_data").insert({
      monitor_tag: TAG,
      timestamp: minute,
      status,
      latency: 10,
      type: "REALTIME",
    });
    await alertingQueue.push(TAG, minute, status);
  }
};
const alertStatuses = async () => (await knex("monitor_alerts_v2").orderBy("id")).map((alert) => alert.alert_status);

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (name: string) => name.slice("/migrations/".length),
      getMigration: async (name: string) => migrations[name],
    },
  });
  await knex("site_data").del();
  await seedSiteData(knex);
  await knex("monitors").where({ tag: TAG }).del();
  await db.insertMonitor({ tag: TAG, name: "API", status: "ACTIVE", monitor_type: "API", cron: "* * * * *" } as never);
});

beforeEach(async () => {
  for (const table of ["monitor_alerts_v2", "monitor_alerts_config_triggers", "monitor_alerts_config", "triggers"]) {
    await knex(table).del();
  }
  await knex("monitoring_data").where({ monitor_tag: TAG }).del();
});

afterAll(async () => {
  await knex.destroy();
});

describe("an UPTIME alert", () => {
  const uptimeAlert = (alert_value: string, failure_threshold: number, success_threshold: number) =>
    CreateMonitorAlertConfig({
      monitor_tags: [TAG],
      alert_for: "UPTIME",
      alert_value,
      failure_threshold,
      success_threshold,
    });

  it("triggers when the uptime of the last checks is below the value, and resolves when it is back", async () => {
    await uptimeAlert("90", 5, 3);

    await check("UP", "UP", "UP", "UP", "UP");
    expect(await alertStatuses()).toEqual([]);

    await check("DOWN");
    expect(await alertStatuses()).toEqual(["TRIGGERED"]);

    await check("UP", "UP", "UP", "UP");
    expect(await alertStatuses()).toEqual(["TRIGGERED"]);

    await check("UP");
    expect(await alertStatuses()).toEqual(["RESOLVED"]);
  });

  it("stays quiet while the uptime of the last checks is not below the value", async () => {
    await uptimeAlert("80", 5, 3);

    await check("UP", "UP", "UP", "UP", "DOWN", "UP", "UP", "UP", "UP", "DOWN");

    expect(await alertStatuses()).toEqual([]);
  });

  it("resolves with a value of 100", async () => {
    await uptimeAlert("100", 2, 2);

    await check("UP", "DOWN");
    expect(await alertStatuses()).toEqual(["TRIGGERED"]);

    await check("UP", "UP");
    expect(await alertStatuses()).toEqual(["RESOLVED"]);
  });

  it("does not resolve while no check of the failure threshold window counts", async () => {
    const setSettings = (settings: object) =>
      knex("monitors")
        .where({ tag: TAG })
        .update({ monitor_settings_json: JSON.stringify(settings) });
    // DEGRADED counts on neither side, so the uptime of a DEGRADED check alone is undefined.
    await setSettings({ uptime_formula_numerator: "up", uptime_formula_denominator: "up + down" });
    try {
      await uptimeAlert("90", 1, 2);

      await check("DOWN");
      expect(await alertStatuses()).toEqual(["TRIGGERED"]);

      await check("UP", "DEGRADED");
      expect(await alertStatuses()).toEqual(["TRIGGERED"]);

      await check("UP");
      expect(await alertStatuses()).toEqual(["RESOLVED"]);
    } finally {
      await setSettings({});
    }
  });

  it("does not count maintenance, incident and raw heartbeat rows", async () => {
    await uptimeAlert("90", 3, 3);

    await check("UP", "UP");
    for (const [type, status] of [
      ["MAINTENANCE", "DOWN"],
      ["INCIDENT", "DOWN"],
      ["SIGNAL", "UP"],
    ]) {
      minute += 60;
      await knex("monitoring_data").insert({ monitor_tag: TAG, timestamp: minute, status, latency: 0, type });
    }
    await check("UP");

    expect(await alertStatuses()).toEqual([]);
  });
});
