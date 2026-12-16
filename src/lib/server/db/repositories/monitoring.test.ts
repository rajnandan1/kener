import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import Knex from "knex";
import type { Knex as KnexType } from "knex";
import { MonitoringRepository } from "./monitoring.js";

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
describe("MonitoringRepository.carryManualStatusForward", () => {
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
    repo = new MonitoringRepository(db);
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("rewrites the default fill after a past manual write", async () => {
    await db("monitoring_data").insert([60, 120, 180].map((ts) => row(ts, "UP", "DEFAULT")));

    await repo.updateMonitoringData(tag, 60, 60, "DEGRADED", "MANUAL", 100);
    await repo.carryManualStatusForward(tag, 60, "DEGRADED", 100);

    expect(await rows()).toEqual([
      [60, "DEGRADED", "MANUAL", null],
      [120, "DEGRADED", "MANUAL", "DEGRADED"],
      [180, "DEGRADED", "MANUAL", "DEGRADED"],
    ]);
  });

  it("rewrites copies of an older manual status, skips overlays, and stops at the next manual write", async () => {
    await db("monitoring_data").insert([
      row(60, "UP", "MANUAL", "UP"),
      row(120, "DOWN", "INCIDENT"),
      row(180, "UP", "MANUAL", "UP"),
      row(240, "DOWN", "MANUAL"),
      row(300, "DOWN", "MANUAL", "DOWN"),
    ]);

    await repo.updateMonitoringData(tag, 60, 60, "DEGRADED", "MANUAL");
    await repo.carryManualStatusForward(tag, 60, "DEGRADED", 0);

    expect(await rows()).toEqual([
      [60, "DEGRADED", "MANUAL", null],
      [120, "DOWN", "INCIDENT", null],
      [180, "DEGRADED", "MANUAL", "DEGRADED"],
      [240, "DOWN", "MANUAL", null],
      [300, "DOWN", "MANUAL", "DOWN"],
    ]);
  });
});
