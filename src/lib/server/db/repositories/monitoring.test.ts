import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Knex from "knex";
import type { Knex as KnexType } from "knex";
import { MonitoringRepository } from "./monitoring.js";
import { UptimeCalculator } from "../../tool.js";

// The status counts tests run on a migrated, throwaway PostgreSQL or MySQL server when TEST_DATABASE_URL names one.
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});

// Repository-level check against in-memory SQLite: getLatestMonitoringDataAllActive
// must return exactly the newest row per requested tag, regardless of insert order.
//
// This test deliberately builds its own throwaway in-memory Knex instead of the
// app-wide db singleton ($lib/server/db/db): the singleton connects to the real
// database configured via DATABASE_URL, which a unit test must never touch. The
// repository takes a Knex instance by constructor precisely to allow this kind
// of isolated fixture.
describe("MonitoringRepository.getLatestMonitoringDataAllActive", () => {
  let db: KnexType;
  let repo: MonitoringRepository;

  beforeAll(async () => {
    db = Knex({
      client: "better-sqlite3",
      connection: { filename: ":memory:" },
      useNullAsDefault: true,
    });
    await db.schema.createTable("monitoring_data", (table) => {
      table.string("monitor_tag").notNullable();
      table.integer("timestamp").notNullable();
      table.string("status");
      table.float("latency");
      table.string("type");
      table.primary(["monitor_tag", "timestamp"]);
    });
    await db("monitoring_data").insert([
      { monitor_tag: "alpha", timestamp: 300, status: "UP", latency: 12, type: "REALTIME" },
      { monitor_tag: "alpha", timestamp: 100, status: "DOWN", latency: 40, type: "REALTIME" },
      { monitor_tag: "alpha", timestamp: 200, status: "DEGRADED", latency: 25, type: "REALTIME" },
      { monitor_tag: "beta", timestamp: 150, status: "UP", latency: 8, type: "REALTIME" },
      { monitor_tag: "ignored", timestamp: 999, status: "UP", latency: 1, type: "REALTIME" },
    ]);
    repo = new MonitoringRepository(db);
  });

  afterAll(async () => {
    await db.destroy();
  });

  it("returns the newest row per requested tag", async () => {
    const rows = await repo.getLatestMonitoringDataAllActive(["alpha", "beta"]);
    const byTag = Object.fromEntries(rows.map((r) => [r.monitor_tag, r]));
    expect(rows).toHaveLength(2);
    expect(byTag["alpha"]).toMatchObject({ timestamp: 300, status: "UP" });
    expect(byTag["beta"]).toMatchObject({ timestamp: 150, status: "UP" });
  });

  it("returns one row per tag even when the input repeats a tag", async () => {
    const rows = await repo.getLatestMonitoringDataAllActive(["alpha", "alpha", "beta"]);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.monitor_tag).sort()).toEqual(["alpha", "beta"]);
  });

  it("skips tags that have no data", async () => {
    const rows = await repo.getLatestMonitoringDataAllActive(["alpha", "missing"]);
    expect(rows).toHaveLength(1);
    expect(rows[0].monitor_tag).toBe("alpha");
  });

  it("returns [] for an empty tag list", async () => {
    expect(await repo.getLatestMonitoringDataAllActive([])).toEqual([]);
  });
});

// #949: a manual write in the past on a NONE monitor that copies its last manual status forward.
describe("MonitoringRepository.updateMonitoringData with carryForward", () => {
  const tag = "none-monitor";
  let db: KnexType;
  let repo: MonitoringRepository;

  const row = (timestamp: number, status: string, type: string, raw_status: string | null = null) => ({
    monitor_tag: tag,
    timestamp,
    status,
    type,
    raw_status,
    latency: 0,
  });

  const rows = async () =>
    (await db("monitoring_data").orderBy("timestamp")).map((r) => [r.timestamp, r.status, r.type, r.raw_status]);

  beforeEach(async () => {
    db = Knex({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true });
    await db.schema.createTable("monitoring_data", (table) => {
      table.string("monitor_tag").notNullable();
      table.integer("timestamp").notNullable();
      table.string("status");
      table.float("latency");
      table.string("type");
      table.text("error_message");
      table.text("raw_status");
      table.primary(["monitor_tag", "timestamp"]);
    });
    await db.schema.createTable("monitors", (table) => {
      table.string("tag").notNullable();
    });
    repo = new MonitoringRepository(db);
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("rewrites the default fill after a past manual write", async () => {
    await db("monitoring_data").insert([60, 120, 180].map((ts) => row(ts, "UP", "DEFAULT")));

    await repo.updateMonitoringData(tag, 60, 60, "DEGRADED", "MANUAL", 100, 0, true);

    expect(await rows()).toEqual([
      [60, "DEGRADED", "MANUAL", null],
      [120, "DEGRADED", "MANUAL", "DEGRADED"],
      [180, "DEGRADED", "MANUAL", "DEGRADED"],
    ]);
  });

  it("does not write the copies again when they are already right", async () => {
    await db("monitoring_data").insert([60, 120, 180].map((ts) => row(ts, "UP", "DEFAULT")));
    const writtenRows = async () => {
      const [{ total }] = await db.raw("select total_changes() as total");
      await repo.updateMonitoringData(tag, 60, 60, "DOWN", "MANUAL", 100, 0, true);
      return (await db.raw("select total_changes() as total"))[0].total - total;
    };

    expect(await writtenRows()).toBe(3);
    expect(await writtenRows()).toBe(1);
  });

  // In production the scheduler and the web server each have a connection to the same SQLite file.
  it.each([false, true])(
    "lets another SQLite connection write until its first write, carryForward %s",
    async (carry) => {
      const dir = mkdtempSync(join(tmpdir(), "kener-monitoring-"));
      const filename = join(dir, "kener.sqlite.db");
      await db.raw("vacuum into ?", [filename]);
      const web = Knex({ client: "better-sqlite3", connection: { filename }, useNullAsDefault: true });
      const schedulerKnex = Knex({ client: "better-sqlite3", connection: { filename }, useNullAsDefault: true });
      const scheduler = await schedulerKnex.client.acquireConnection();
      // Without a timeout, a lock fails at once.
      scheduler.pragma("busy_timeout = 0");
      const prototype = web.client.constructor.prototype;
      const query = prototype._query;
      const schedulerWrite = vi.fn(() =>
        scheduler
          .prepare("insert into monitoring_data (monitor_tag, timestamp, status) values (?, 300, 'UP')")
          .run(tag),
      );
      const spy = vi.spyOn(prototype, "_query").mockImplementation(async function (this: unknown, ...args: unknown[]) {
        if (/^insert/i.test((args[1] as { sql: string }).sql)) schedulerWrite();
        return query.apply(this, args);
      });
      try {
        await new MonitoringRepository(web).updateMonitoringData(tag, 60, 60, "DOWN", "MANUAL", 0, 0, carry);

        expect(schedulerWrite).toHaveBeenCalledOnce();
        expect(await web("monitoring_data").orderBy("timestamp").pluck("timestamp")).toEqual([60, 300]);
      } finally {
        spy.mockRestore();
        schedulerKnex.client.releaseConnection(scheduler);
        await schedulerKnex.destroy();
        await web.destroy();
        rmSync(dir, { recursive: true });
      }
    },
  );

  it("rewrites copies of an older manual status, skips overlays, and stops at the next manual write", async () => {
    await db("monitoring_data").insert([
      row(60, "UP", "MANUAL", "UP"),
      row(120, "DOWN", "INCIDENT"),
      row(180, "UP", "MANUAL", "UP"),
      row(240, "DOWN", "MANUAL"),
      row(300, "DOWN", "MANUAL", "DOWN"),
    ]);

    await repo.updateMonitoringData(tag, 60, 60, "DEGRADED", "MANUAL", 0, 0, true);

    expect(await rows()).toEqual([
      [60, "DEGRADED", "MANUAL", null],
      [120, "DOWN", "INCIDENT", null],
      [180, "DEGRADED", "MANUAL", "DEGRADED"],
      [240, "DOWN", "MANUAL", null],
      [300, "DOWN", "MANUAL", "DOWN"],
    ]);
  });
});

describe("MonitoringRepository status counts", () => {
  const TAG = "status-counts";
  const DAY = 86400;
  const START = 1_700_000_000;
  let db: KnexType;
  let repo: MonitoringRepository;

  const EXPECTED = [
    { countOfUp: 2, countOfDown: 0, avgLatency: 1000, latencyCount: 3 },
    { countOfUp: 4, countOfDown: 1, avgLatency: 100, latencyCount: 4 },
  ];

  beforeAll(async () => {
    if (process.env.TEST_DATABASE_URL) {
      const { default: knexOb } = await import("../../../../../knexfile");
      db = Knex(knexOb);
    } else {
      db = Knex({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true });
      await db.schema.createTable("monitoring_data", (table) => {
        table.string("monitor_tag").notNullable();
        table.integer("timestamp").notNullable();
        table.string("status");
        table.float("latency");
        table.string("type");
        table.primary(["monitor_tag", "timestamp"]);
      });
    }
    await db("monitoring_data").where("monitor_tag", TAG).del();
    const row = (timestamp: number, status: string, latency: number | null) => ({
      monitor_tag: TAG,
      timestamp,
      status,
      latency,
      type: "REALTIME",
    });
    await db("monitoring_data").insert([
      row(START, "NO_DATA", 0),
      row(START + 60, "UP", 1500),
      row(START + 120, "UP", 1500),
      row(START + DAY, "UP", 100),
      row(START + DAY + 60, "UP", 100),
      row(START + DAY + 120, "UP", 100),
      row(START + DAY + 180, "UP", 100),
      row(START + DAY + 240, "DOWN", null),
    ]);
    repo = new MonitoringRepository(db);
  });

  afterAll(async () => {
    await db("monitoring_data").where("monitor_tag", TAG).del();
    await db.destroy();
  });

  it("counts the rows behind each interval's average", async () => {
    expect(await repo.getStatusCountsByInterval(TAG, START, DAY, 2)).toMatchObject(EXPECTED);
  });

  it("counts the rows behind each monitor's average", async () => {
    expect(await repo.getStatusCountsByIntervalGroupedByMonitor([TAG], START, DAY, 2)).toMatchObject(EXPECTED);
  });

  it("counts the rows behind the average of the last N rows", async () => {
    expect(await repo.getStatusCountsForLastN(TAG, 5)).toMatchObject(EXPECTED[1]);
  });

  it("gets the same average from per-day entries as from one interval over the same rows", async () => {
    const perDay = UptimeCalculator(await repo.getStatusCountsByInterval(TAG, START, DAY, 2));
    const whole = UptimeCalculator(await repo.getStatusCountsByInterval(TAG, START, 2 * DAY, 1));
    expect([perDay.avgLatency, whole.avgLatency]).toEqual(["486ms", "486ms"]); // 3400ms over 7 readings
  });
});

// A heartbeat receipt (type SIGNAL) is not a check: it gives the status and the time, not the value.
describe("MonitoringRepository latest value of a heartbeat monitor", () => {
  const TAGS = ["hb-one", "hb-many", "hb-only", "hb-empty", "hb-untyped", "hb-none"];
  let db: KnexType;
  let repo: MonitoringRepository;

  beforeAll(async () => {
    if (process.env.TEST_DATABASE_URL) {
      const { default: knexOb } = await import("../../../../../knexfile");
      db = Knex(knexOb);
    } else {
      db = Knex({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true });
      await db.schema.createTable("monitoring_data", (table) => {
        table.string("monitor_tag").notNullable();
        table.integer("timestamp").notNullable();
        table.string("status");
        table.float("latency");
        table.string("type");
        table.primary(["monitor_tag", "timestamp"]);
      });
    }
    await db("monitoring_data").whereIn("monitor_tag", TAGS).del();
    const row = (
      monitor_tag: string,
      timestamp: number,
      type: string | null,
      latency: number | null,
      status = "UP",
    ) => ({ monitor_tag, timestamp, status, latency, type });
    await db("monitoring_data").insert([
      row("hb-one", 60, "REALTIME", 5000),
      row("hb-one", 120, "REALTIME", 42000, "DOWN"),
      row("hb-one", 121, "SIGNAL", null),
      row("hb-many", 60, "MANUAL", 7),
      row("hb-many", 61, "SIGNAL", null),
      row("hb-many", 62, "SIGNAL", null),
      row("hb-many", 63, "SIGNAL", null),
      row("hb-only", 61, "SIGNAL", null),
      row("hb-only", 62, "SIGNAL", null),
      row("hb-empty", 60, "REALTIME", 9),
      row("hb-empty", 120, "REALTIME", null, "NO_DATA"),
      row("hb-empty", 121, "SIGNAL", null),
      row("hb-untyped", 60, null, 11),
      row("hb-untyped", 61, "SIGNAL", null),
    ]);
    repo = new MonitoringRepository(db);
  });

  afterAll(async () => {
    await db("monitoring_data").whereIn("monitor_tag", TAGS).del();
    await db.destroy();
  });

  it.each([
    ["keeps the value of the check before a heartbeat", "hb-one", 121, 42000],
    ["looks past several heartbeats", "hb-many", 63, 7],
    ["has no value with only heartbeats", "hb-only", 62, null],
    ["has no value when the newest check has none", "hb-empty", 121, null],
    ["counts a row without a type as a check", "hb-untyped", 61, 11],
  ])("%s", async (_, tag, timestamp, latency) => {
    // Status and time stay those of the heartbeat.
    const expected = { monitor_tag: tag, timestamp, status: "UP", type: "SIGNAL", latency };
    expect(await repo.getLatestMonitoringData(tag)).toMatchObject(expected);
    expect(await repo.getLatestMonitoringDataAllActive([tag])).toMatchObject([expected]);
  });

  it("returns nothing for a monitor without rows", async () => {
    expect(await repo.getLatestMonitoringData("hb-none")).toBeUndefined();
  });
});
