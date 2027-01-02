import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";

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

import db from "$lib/server/db/db";
import { GetNowTimestampUTC } from "$lib/server/tool";
import { load } from "./+page.server";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const HOUR = 3600;
const DAY = 24 * HOUR;
const ONE_TIME = "FREQ=MINUTELY;COUNT=1";

/** A maintenance with one event of one hour at each start, given in seconds from now. */
async function addMaintenance(rrule: string, starts: number[]) {
  const now = GetNowTimestampUTC();
  const { id } = await db.createMaintenance({
    title: "Patch window",
    start_date_time: now + (starts[0] ?? 0),
    rrule,
    duration_seconds: HOUR,
    is_global: "YES",
  });
  const eventIds: number[] = [];
  for (const start of starts) {
    const window = { start_date_time: now + start, end_date_time: now + start + HOUR };
    eventIds.push((await db.createMaintenanceEvent({ maintenance_id: id, ...window })).id);
  }
  return { id, eventIds };
}

const loadPage = async (id: number, query = "") =>
  (await load({
    params: { maintenance_id: String(id) },
    url: new URL(`http://localhost/maintenances/${id}${query}`),
    parent: async () => ({ canSeeHiddenMonitors: false }),
  } as unknown as Parameters<typeof load>[0])) as {
    maintenanceEvent: { id: number };
    maintenance: { events: { id: number }[] };
    updates: { event_id: number; message: string }[];
  };

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (file: string) => file.slice(file.lastIndexOf("/") + 1),
      getMigration: async (file: string) => migrations[file],
    },
  });
}, 60_000);

beforeEach(async () => {
  await knex("maintenances_events").del();
  await knex("maintenances").del();
});

afterAll(async () => {
  await knex.destroy();
});

describe("/maintenances/{maintenance_id}?type=maintenance", () => {
  it.each([
    ["the daily event in progress", "FREQ=DAILY", [-3 * DAY, -2 * DAY, -DAY, -600, DAY], 3],
    ["the next daily event between two events", "FREQ=DAILY", [-3 * DAY, -2 * DAY, -DAY, HOUR, DAY], 3],
    ["the last daily event when all are past", "FREQ=DAILY", [-3 * DAY, -2 * DAY, -DAY], 2],
    ["a one-time event that ended 10 days ago", ONE_TIME, [-10 * DAY], 0],
    ["a one-time event that starts in 45 days", ONE_TIME, [45 * DAY], 0],
    ["the next of two events that are more than 30 days away", "FREQ=DAILY", [45 * DAY, 60 * DAY], 0],
    ["the event after a cancelled next event", "FREQ=DAILY", [-DAY, HOUR, DAY], 2, [1]],
    ["the last event before a cancelled next event", "FREQ=DAILY", [-2 * DAY, -DAY, HOUR], 1, [2]],
    ["the last event when all are cancelled", "FREQ=DAILY", [HOUR, DAY], 1, [0, 1]],
  ])("opens %s", async (_name, rrule, starts, wanted, cancelled: number[] = []) => {
    // A second maintenance makes the maintenance ID and the event IDs differ
    await addMaintenance(ONE_TIME, [0, 0, 0, 0, 0, 0]);
    const { id, eventIds } = await addMaintenance(rrule, starts);
    for (const eventId of eventIds) await db.insertMaintenanceUpdate(eventId, `For event ${eventId}`, 1000);
    for (const index of cancelled) await db.updateMaintenanceEventStatus(eventIds[index], "CANCELLED");

    const data = await loadPage(id, "?type=maintenance");

    expect(data.maintenanceEvent.id).toBe(eventIds[wanted]);
    expect(data.updates).toMatchObject([{ message: `For event ${eventIds[wanted]}` }]);
    expect(data.maintenance.events.map((event) => event.id)).toContain(eventIds[wanted]);
  });

  it("does not read every event of the maintenance", async () => {
    const { id } = await addMaintenance("FREQ=DAILY", [-DAY, HOUR]);
    const readAll = vi.spyOn(db, "getMaintenanceEventsByMaintenanceId");

    await loadPage(id, "?type=maintenance");

    expect(readAll).not.toHaveBeenCalled();
  });

  it("gives a 404 for a maintenance without events", async () => {
    const { id } = await addMaintenance(ONE_TIME, []);

    await expect(loadPage(id, "?type=maintenance")).rejects.toMatchObject({ status: 404 });
  });
});

describe("/maintenances/{event_id}", () => {
  it("opens that event with only its own updates, newest first", async () => {
    const { eventIds } = await addMaintenance("FREQ=DAILY", [-DAY, -600, DAY]);
    await db.insertMaintenanceUpdate(eventIds[0], "First", 1000);
    await db.insertMaintenanceUpdate(eventIds[1], "Other event", 1500);
    await db.insertMaintenanceUpdate(eventIds[0], "Third", 2000);
    await db.insertMaintenanceUpdate(eventIds[0], "Second", 1500);

    const data = await loadPage(eventIds[0]);

    expect(data.maintenanceEvent.id).toBe(eventIds[0]);
    expect(data.updates.map((update) => update.message)).toEqual(["Third", "Second", "First"]);
    expect((await loadPage(eventIds[2])).updates).toEqual([]);
  });
});
