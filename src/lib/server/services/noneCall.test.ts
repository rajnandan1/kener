import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";

// #1010: the status that a NONE monitor copies forward with "Override with last known status".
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

import db from "$lib/server/db/db";
import NoneCall from "./noneCall";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const TAG = "none-last-known";

const at = (minute: number) => 1_700_000_040 + minute * 60;
type Row = [minute: number, status: string, type: string];
const insertRows = (rows: Row[]) =>
  knex("monitoring_data").insert(
    rows.map(([minute, status, type]) => ({ monitor_tag: TAG, timestamp: at(minute), status, type, latency: 0 })),
  );
const statusAt = async (minute: number, overrideWithLastKnownStatus = true) => {
  const monitor = { tag: TAG, monitor_type: "NONE" as const, type_data: { overrideWithLastKnownStatus } };
  return (await new NoneCall(monitor).execute(at(minute)))?.status ?? null;
};

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (name: string) => name.slice("/migrations/".length),
      getMigration: async (name: string) => migrations[name],
    },
  });
});

beforeEach(async () => {
  await knex("monitoring_data").where("monitor_tag", TAG).del();
});

afterAll(async () => {
  await knex("monitoring_data").where("monitor_tag", TAG).del();
  await knex.destroy();
});

describe("NoneCall with the last known status", () => {
  it.each([0, -4.5, null])("copies the stored value %s as it is", async (latency) => {
    await knex("monitoring_data").insert({
      monitor_tag: TAG,
      timestamp: at(0),
      status: "UP",
      type: "MANUAL",
      latency,
    });
    const monitor = { tag: TAG, monitor_type: "NONE" as const, type_data: { overrideWithLastKnownStatus: true } };

    expect(await new NoneCall(monitor).execute(at(1))).toMatchObject({ latency });
  });

  it.each(["INCIDENT", "MAINTENANCE"])("gives the manual status again after %s rows", async (type) => {
    await insertRows([
      [0, "DOWN", "MANUAL"],
      [1, "DEGRADED", type],
      [2, "DEGRADED", type],
    ]);

    expect(await statusAt(3)).toBe("DOWN");
  });

  it("looks past two overlays one after the other", async () => {
    await insertRows([
      [0, "DOWN", "MANUAL"],
      [1, "DEGRADED", "INCIDENT"],
      [2, "MAINTENANCE", "MAINTENANCE"],
    ]);

    expect(await statusAt(3)).toBe("DOWN");
  });

  it("uses a future manual write only from its minute on", async () => {
    await insertRows([
      [0, "DOWN", "MANUAL"],
      [60, "UP", "MANUAL"],
    ]);

    expect(await statusAt(59)).toBe("DOWN");
    expect(await statusAt(60)).toBe("UP");
    expect(await statusAt(61)).toBe("UP");
  });

  it("does not bring back a manual status that the default status replaced", async () => {
    await insertRows([
      [0, "DOWN", "MANUAL"],
      [1, "UP", "DEFAULT"],
      [2, "DEGRADED", "INCIDENT"],
      [60, "DOWN", "MANUAL"],
    ]);

    expect(await statusAt(3)).toBeNull();
  });

  // For example an API monitor with one corrected minute, then changed to NONE.
  it("does not bring back a manual status that newer check rows replaced", async () => {
    await insertRows([
      [0, "DOWN", "MANUAL"],
      [1, "UP", "REALTIME"],
      [2, "UP", "REALTIME"],
      [3, "DEGRADED", "INCIDENT"],
      [60, "DOWN", "MANUAL"],
    ]);

    expect(await statusAt(4)).toBeNull();
  });

  it("copies nothing while the option is off, and the newest manual status when it is on again", async () => {
    await insertRows([
      [0, "DOWN", "MANUAL"],
      [1, "DEGRADED", "INCIDENT"],
    ]);

    expect(await statusAt(2, false)).toBeNull();
    expect(await statusAt(2)).toBe("DOWN");
  });

  it("copies nothing from overlay rows alone, also with a manual write ahead", async () => {
    await insertRows([
      [0, "DEGRADED", "INCIDENT"],
      [1, "MAINTENANCE", "MAINTENANCE"],
      [60, "DOWN", "MANUAL"],
    ]);

    expect(await statusAt(2)).toBeNull();
  });

  // One row per monitor and minute: the overlay replaces a manual write of the same minute.
  it("falls back to the older manual status when an overlay took the row of a newer one", async () => {
    await insertRows([
      [0, "DEGRADED", "MANUAL"],
      [1, "DOWN", "INCIDENT"],
    ]);

    expect(await statusAt(2)).toBe("DEGRADED");
  });
});
