import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

const { hourlyJob } = vi.hoisted(() => ({
  hourlyJob: { run: (async () => {}) as (job: unknown) => Promise<unknown> },
}));
vi.mock("$lib/server/cache/cache", () => ({
  getCache: async (_key: string, fetcher?: () => unknown) => (fetcher ? await fetcher() : null),
  setCache: async () => {},
  deleteCache: async () => {},
}));
vi.mock("$lib/server/queues/subscriberQueue", () => ({ default: { push: vi.fn() } }));
vi.mock("$lib/server/queues/alertingQueue", () => ({ default: { push: vi.fn() } }));
vi.mock("$lib/server/queues/q", () => ({
  default: {
    createQueue: () => ({ upsertJobScheduler: async () => {} }),
    createWorker: (_queue: unknown, processor: (job: unknown) => Promise<unknown>) => {
      hourlyJob.run = processor;
      return { on: () => {}, close: async () => {} };
    },
  },
}));

import db from "$lib/server/db/db";
import {
  AddMaintenanceUpdate,
  CreateMaintenance,
  DeleteMaintenance,
  DeleteMaintenanceEvent,
  DeleteMaintenanceUpdate,
  GetMaintenanceUpdates,
  UpdateMaintenance,
  UpdateMaintenanceEvent,
  UpdateMaintenanceEventStatuses,
  UpdateMaintenanceUpdate,
} from "$lib/server/controllers/maintenanceController";
import subscriberQueue from "$lib/server/queues/subscriberQueue";
import scheduler from "./maintenanceScheduler";
import { seed as seedSiteData } from "../../../../seeds/site_data";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const NEW_YORK = "America/New_York";
const HOUR = 3600;
const DAY = 24 * HOUR;

const seconds = (iso: string) => Date.parse(iso) / 1000;
const setClock = (iso: string) => vi.setSystemTime(new Date(iso));
const hourlyRun = async (iso: string) => {
  setClock(iso);
  await hourlyJob.run({});
};

const wallClock = (startDateTime: number, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
    .format(new Date(startDateTime * 1000))
    .replace(/ /g, " ");

const eventRows = (id: number) => knex("maintenances_events").where({ maintenance_id: id }).orderBy("start_date_time");
const eventTimes = async (id: number, timeZone: string) =>
  (await eventRows(id)).map((event) => wallClock(event.start_date_time, timeZone));

const createMaintenance = async (start: string, rrule: string, timezone?: string) =>
  (
    await CreateMaintenance({
      title: "Patch window",
      start_date_time: seconds(start),
      rrule,
      duration_seconds: 1800,
      ...(timezone ? { timezone } : {}),
    })
  ).maintenance_id;

const withCreatedEmail = async (run: () => Promise<void>) => {
  const key = "globalMaintenanceNotificationSettings";
  const row = await knex("site_data").where({ key }).first();
  const settings = JSON.parse(row.value);
  const value = JSON.stringify({ ...settings, event_types: { ...settings.event_types, created: true } });
  await knex("site_data").where({ key }).update({ value });
  try {
    await run();
  } finally {
    await knex("site_data").where({ key }).update({ value: row.value });
  }
};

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
  await scheduler.start();
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await knex("maintenances_events").del();
  await knex("maintenances").del();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await knex.destroy();
});

describe("a recurring maintenance with a timezone keeps its local time (issue 917)", () => {
  it("runs Every Monday at 10:00 AM New York at 10:00 AM after clocks go back on Nov 1, 2026", async () => {
    setClock("2026-10-25T12:00:00Z");
    const id = await createMaintenance("2026-10-05T14:00:00Z", "FREQ=WEEKLY;BYDAY=MO", NEW_YORK);

    await hourlyRun("2026-10-27T12:00:00Z");

    expect(await eventTimes(id, NEW_YORK)).toEqual(["Mon, Oct 26, 10:00 AM", "Mon, Nov 2, 10:00 AM"]);
  });

  it("runs Every Monday at 10:00 AM New York at 10:00 AM after clocks go forward on Mar 8, 2026", async () => {
    setClock("2026-03-01T12:00:00Z");
    const id = await createMaintenance("2026-02-02T15:00:00Z", "FREQ=WEEKLY;BYDAY=MO", NEW_YORK);

    await hourlyRun("2026-03-03T12:00:00Z");

    expect(await eventTimes(id, NEW_YORK)).toEqual(["Mon, Mar 2, 10:00 AM", "Mon, Mar 9, 10:00 AM"]);
  });

  it("runs Every Monday at 10:00 PM New York on Monday night, not Sunday night", async () => {
    setClock("2026-10-07T12:00:00Z");
    const id = await createMaintenance("2026-10-06T02:00:00Z", "FREQ=WEEKLY;BYDAY=MO", NEW_YORK);

    await hourlyRun("2026-10-08T12:00:00Z");

    expect(await eventTimes(id, NEW_YORK)).toEqual(["Mon, Oct 12, 10:00 PM"]);
  });
});

describe("a maintenance without a timezone repeats in UTC as before", () => {
  it("keeps 14:00 UTC across Nov 1, 2026, which moves to 9:00 AM New York", async () => {
    setClock("2026-10-25T12:00:00Z");
    const id = await createMaintenance("2026-10-05T14:00:00Z", "FREQ=WEEKLY;BYDAY=MO");

    await hourlyRun("2026-10-27T12:00:00Z");

    expect(await eventTimes(id, NEW_YORK)).toEqual(["Mon, Oct 26, 10:00 AM", "Mon, Nov 2, 9:00 AM"]);
  });

  it("still reads BYDAY on the UTC date, so a Monday 10:00 PM New York start fires on Sunday night", async () => {
    setClock("2026-10-07T12:00:00Z");
    const id = await createMaintenance("2026-10-06T02:00:00Z", "FREQ=WEEKLY;BYDAY=MO");

    await hourlyRun("2026-10-08T12:00:00Z");

    expect(await eventTimes(id, NEW_YORK)).toEqual(["Sun, Oct 11, 10:00 PM"]);
  });
});

describe("the hourly scheduler", () => {
  const atNoon = "FREQ=DAILY";

  it("creates no second event on the next hourly run", async () => {
    setClock("2026-10-29T12:00:00Z");
    const id = await createMaintenance("2026-10-20T14:00:00Z", atNoon, NEW_YORK);

    await hourlyRun("2026-10-29T13:00:00Z");
    const firstRun = await eventRows(id);
    expect(firstRun.every((event) => event.end_date_time === event.start_date_time + 1800)).toBe(true);
    expect(await hourlyJob.run({})).toMatchObject({ total: 1, eventsCreated: 0 });
    await hourlyRun("2026-10-29T14:30:00Z");
    await hourlyRun("2026-10-29T15:00:00Z");

    expect(firstRun).toHaveLength(7);
    expect((await eventRows(id)).map((event) => event.start_date_time)).toEqual([
      ...firstRun.map((event) => event.start_date_time),
      seconds("2026-11-05T15:00:00Z"),
    ]);
  });

  it("includes an occurrence exactly 7 days ahead and leaves the next second for a later run", async () => {
    setClock("2026-10-29T13:59:59Z");
    const id = await createMaintenance("2026-11-05T15:00:00Z", "FREQ=DAILY;COUNT=2", NEW_YORK);
    await knex("maintenances_events").where({ maintenance_id: id }).del();

    await hourlyRun("2026-10-29T14:59:59Z");
    expect(await eventRows(id)).toHaveLength(0);

    await hourlyRun("2026-10-29T15:00:00Z");
    expect((await eventRows(id)).map((event) => event.start_date_time)).toEqual([seconds("2026-11-05T15:00:00Z")]);
  });

  it("uses a window of 168 hours across a clock change on every server timezone", async () => {
    setClock("2026-10-29T14:00:00Z");
    const id = await createMaintenance("2026-11-05T15:00:01Z", "FREQ=DAILY;COUNT=2", NEW_YORK);
    await knex("maintenances_events").where({ maintenance_id: id }).del();

    await hourlyRun("2026-10-29T15:00:00Z");

    expect(await eventRows(id)).toHaveLength(0);
  });

  it("creates one event for a repeated local time and one for a missing local time", async () => {
    setClock("2026-10-30T00:00:00Z");
    const repeated = await createMaintenance("2026-10-20T05:30:00Z", atNoon, NEW_YORK);
    setClock("2026-03-07T00:00:00Z");
    const missing = await createMaintenance("2026-03-01T07:30:00Z", "FREQ=DAILY;BYHOUR=2,3;BYMINUTE=30", NEW_YORK);

    await hourlyRun("2026-03-08T01:00:00Z");
    await knex("maintenances_events").where({ maintenance_id: repeated }).del();
    await hourlyRun("2026-10-30T12:00:00Z");

    const times = await eventTimes(repeated, NEW_YORK);
    expect(times.filter((time) => time.startsWith("Sun, Nov 1"))).toEqual(["Sun, Nov 1, 1:30 AM"]);
    const gapDay = (await eventRows(missing)).filter(
      (event) => event.start_date_time === seconds("2026-03-08T07:30:00Z"),
    );
    expect(gapDay).toHaveLength(1);
  });

  it("stops at an UNTIL instant", async () => {
    setClock("2026-10-30T00:00:00Z");
    const id = await createMaintenance("2026-10-20T14:00:00Z", "FREQ=DAILY;UNTIL=20261102T150000Z", NEW_YORK);

    await hourlyRun("2026-10-30T01:00:00Z");

    expect((await eventTimes(id, NEW_YORK)).at(-1)).toBe("Mon, Nov 2, 10:00 AM");
    expect(await eventRows(id)).toHaveLength(4);
  });

  it("reads a local time in every occurrence after a timezone is added to an existing maintenance", async () => {
    setClock("2026-10-25T12:00:00Z");
    const id = await createMaintenance("2026-10-05T14:00:00Z", "FREQ=WEEKLY;BYDAY=MO");

    await UpdateMaintenance(id, { timezone: NEW_YORK });
    await hourlyRun("2026-10-27T12:00:00Z");

    expect(await eventTimes(id, NEW_YORK)).toEqual(["Mon, Oct 26, 10:00 AM", "Mon, Nov 2, 10:00 AM"]);
  });
});

describe("UpdateMaintenance with a timezone", () => {
  const weekly = "FREQ=WEEKLY;BYDAY=MO";
  const ongoing = async (id: number) => (await eventRows(id)).filter((event) => event.status === "ONGOING");

  it("replaces a READY event when the timezone changes, so no old event stays 1 hour beside a new one", async () => {
    setClock("2026-11-02T12:00:00Z");
    const id = await createMaintenance("2026-07-06T14:00:00Z", "FREQ=DAILY");
    await hourlyRun("2026-11-02T13:30:00Z");
    await UpdateMaintenanceEventStatuses();
    expect((await eventRows(id)).slice(0, 2).map((event) => event.status)).toEqual(["READY", "SCHEDULED"]);

    await UpdateMaintenance(id, { timezone: NEW_YORK });
    await hourlyRun("2026-11-02T13:40:00Z");

    const times = await eventTimes(id, NEW_YORK);
    expect(times.at(0)).toBe("Mon, Nov 2, 10:00 AM");
    expect(times.filter((time) => !time.endsWith("10:00 AM"))).toEqual([]);
  });

  it("keeps an event that has already started", async () => {
    setClock("2026-07-06T12:00:00Z");
    const id = await createMaintenance("2026-07-06T14:00:00Z", weekly, NEW_YORK);
    setClock("2026-07-06T14:10:00Z");
    await UpdateMaintenanceEventStatuses();

    await UpdateMaintenance(id, { timezone: "America/Chicago" });

    expect(await ongoing(id)).toHaveLength(1);
    expect((await ongoing(id))[0].start_date_time).toBe(seconds("2026-07-06T14:00:00Z"));
  });

  it("does not touch events when the timezone stays the same", async () => {
    setClock("2026-07-06T12:00:00Z");
    const id = await createMaintenance("2026-07-06T14:00:00Z", weekly, NEW_YORK);
    const before = await eventRows(id);

    await UpdateMaintenance(id, { timezone: NEW_YORK, title: "Renamed" });

    expect(await eventRows(id)).toEqual(before);
  });

  it.each([null, "", "   "])("clears the timezone with %j and repeats in UTC again", async (timezone) => {
    setClock("2026-10-25T12:00:00Z");
    const id = await createMaintenance("2026-10-05T14:00:00Z", weekly, NEW_YORK);

    await UpdateMaintenance(id, { timezone });
    await hourlyRun("2026-10-27T12:00:00Z");

    expect((await db.getMaintenanceById(id))?.timezone).toBeNull();
    expect(await eventTimes(id, NEW_YORK)).toEqual(["Mon, Oct 26, 10:00 AM", "Mon, Nov 2, 9:00 AM"]);
  });

  it("treats an empty timezone on a row with no timezone as no change", async () => {
    setClock("2026-07-06T12:00:00Z");
    const id = await createMaintenance("2026-07-06T14:00:00Z", weekly);
    const before = await eventRows(id);

    await UpdateMaintenance(id, { timezone: "" });

    expect(await eventRows(id)).toEqual(before);
  });

  it("keeps the event of a one-time maintenance, because a timezone does not move it", async () => {
    setClock("2026-07-06T12:00:00Z");
    const id = await createMaintenance("2026-07-10T14:00:00Z", "FREQ=MINUTELY;COUNT=1");
    const before = await eventRows(id);

    await UpdateMaintenance(id, { timezone: NEW_YORK });

    expect(await eventRows(id)).toEqual(before);
  });

  it("rejects an unknown timezone and changes nothing", async () => {
    setClock("2026-07-06T12:00:00Z");
    const id = await createMaintenance("2026-07-06T14:00:00Z", weekly, NEW_YORK);

    await expect(UpdateMaintenance(id, { timezone: "Mars/Olympus_Mons" })).rejects.toThrow(/Mars\/Olympus_Mons/);
    expect((await db.getMaintenanceById(id))?.timezone).toBe(NEW_YORK);
    await expect(
      CreateMaintenance({
        title: "Bad zone",
        start_date_time: seconds("2026-07-06T14:00:00Z"),
        rrule: weekly,
        duration_seconds: 60,
        timezone: "Mars/Olympus_Mons",
      }),
    ).rejects.toThrow(/Mars\/Olympus_Mons/);
    expect(await knex("maintenances").where({ title: "Bad zone" })).toHaveLength(0);
  });
});

describe("CreateMaintenance", () => {
  const fields = { title: "Patch", start_date_time: seconds("2026-07-10T14:00:00Z"), rrule: "FREQ=DAILY" };

  beforeEach(() => {
    setClock("2026-07-06T12:00:00Z");
    vi.mocked(subscriberQueue.push).mockClear();
  });

  it.each([
    ["title", { title: "" }, "Title is required"],
    ["start", { start_date_time: 0 }, "Start date/time is required"],
    ["rrule", { rrule: "" }, "RRULE is required"],
    ["a missing duration", { duration_seconds: 0 }, "Duration must be greater than 0"],
    ["a negative duration", { duration_seconds: -1 }, "Duration must be greater than 0"],
  ])("rejects %s", async (_name, change, message) => {
    await expect(CreateMaintenance({ ...fields, duration_seconds: 60, ...change })).rejects.toThrow(message);
  });

  it("keeps a one-second duration, the description, the global flag and one monitor", async () => {
    await knex("monitors").where({ tag: "patch-api" }).del();
    await knex("monitors").insert({
      tag: "patch-api",
      name: "API",
      status: "ACTIVE",
      monitor_type: "NONE",
      type_data: "{}",
      cron: "* * * * *",
    });
    const { maintenance_id: id } = await CreateMaintenance({
      ...fields,
      duration_seconds: 1,
      description: "Kernel patches",
      is_global: "NO",
      monitors: [{ monitor_tag: "patch-api", monitor_impact: "DOWN" }],
    });

    expect(await db.getMaintenanceById(id)).toMatchObject({ description: "Kernel patches", is_global: "NO" });
    expect((await eventRows(id))[0]).toMatchObject({ end_date_time: seconds("2026-07-10T14:00:01Z") });
    expect(await db.getMaintenanceMonitors(id)).toMatchObject([{ monitor_tag: "patch-api", monitor_impact: "DOWN" }]);

    await UpdateMaintenance(id, { monitors: [] });
    expect(await db.getMaintenanceMonitors(id)).toEqual([]);
    await UpdateMaintenance(id, { monitors: [{ monitor_tag: "patch-api", monitor_impact: "DEGRADED" }] });
    expect(await db.getMaintenanceMonitors(id)).toMatchObject([{ monitor_impact: "DEGRADED" }]);
    await knex("maintenance_monitors").where({ maintenance_id: id }).del();
    await knex("monitors").where({ tag: "patch-api" }).del();
  });

  it("sends the description in the created notification when that setting is on", async () => {
    await withCreatedEmail(async () => {
      await CreateMaintenance({ ...fields, duration_seconds: 60, description: "Kernel patches" });
      await hourlyRun("2026-07-06T12:30:00Z");
    });

    const notifications = vi.mocked(subscriberQueue.push).mock.calls.map((call) => JSON.stringify(call));
    expect(notifications.length).toBeGreaterThan(1);
    expect(notifications.filter((text) => !text.includes("Kernel patches"))).toEqual([]);
  });

  it("defaults the description to null and the global flag to YES", async () => {
    const { maintenance_id: id } = await CreateMaintenance({ ...fields, duration_seconds: 60 });

    expect(await db.getMaintenanceById(id)).toMatchObject({ description: null, is_global: "YES" });
  });
});

describe("a one-time maintenance", () => {
  const oneTime = "FREQ=MINUTELY;COUNT=1";

  beforeEach(() => {
    setClock("2026-07-06T12:00:00Z");
  });

  it("creates its event at the start time", async () => {
    const id = await createMaintenance("2026-07-10T14:00:00Z", oneTime);

    expect((await eventRows(id)).map((event) => event.start_date_time)).toEqual([seconds("2026-07-10T14:00:00Z")]);
  });

  it("creates an event for a start up to 1 day ago and none for an older start", async () => {
    const dayOld = await createMaintenance("2026-07-05T12:00:00Z", oneTime);
    const older = await createMaintenance("2026-07-05T11:59:59Z", oneTime);

    expect(await eventRows(dayOld)).toHaveLength(1);
    expect(await eventRows(older)).toHaveLength(0);
  });

  it.each([
    ["SCHEDULED", 1],
    ["READY", 1],
    ["ONGOING", 1],
    ["COMPLETED", 2],
    ["CANCELLED", 2],
  ])("moving it moves a %s event or keeps the event as history", async (status, rows) => {
    const id = await createMaintenance("2026-07-10T14:00:00Z", oneTime);
    await knex("maintenances_events").where({ maintenance_id: id }).update({ status });
    const [before] = await eventRows(id);

    await UpdateMaintenance(id, { start_date_time: seconds("2026-07-11T14:00:00Z") });

    const events = await eventRows(id);
    expect(events).toHaveLength(rows);
    expect(events[0].id).toBe(before.id);
    expect(events.at(-1)).toMatchObject({
      start_date_time: seconds("2026-07-11T14:00:00Z"),
      end_date_time: seconds("2026-07-11T14:30:00Z"),
      status: "SCHEDULED",
    });
  });

  it("keeps an ONGOING event and its ID when only the duration changes", async () => {
    const id = await createMaintenance("2026-07-06T11:50:00Z", oneTime);
    const [before] = await eventRows(id);
    expect(before.status).toBe("ONGOING");

    await UpdateMaintenance(id, { duration_seconds: 2 * HOUR });

    expect(await eventRows(id)).toMatchObject([
      { id: before.id, status: "ONGOING", end_date_time: seconds("2026-07-06T13:50:00Z") },
    ]);
  });

  it("keeps an event that started 2 days ago when 3 days become 4 days", async () => {
    setClock("2026-07-04T12:00:00Z");
    const id = await createMaintenance("2026-07-04T12:00:00Z", oneTime);
    await UpdateMaintenance(id, { duration_seconds: 3 * DAY });
    const [before] = await eventRows(id);
    setClock("2026-07-06T12:00:00Z");

    await UpdateMaintenance(id, { duration_seconds: 4 * DAY });

    expect(await eventRows(id)).toMatchObject([
      { id: before.id, status: "ONGOING", end_date_time: seconds("2026-07-08T12:00:00Z") },
    ]);
  });

  it("keeps one open event when a recurring maintenance becomes one-time", async () => {
    const id = await createMaintenance("2026-07-06T14:00:00Z", "FREQ=DAILY");
    await hourlyRun("2026-07-06T13:00:00Z");
    const before = await eventRows(id);
    expect(before.length).toBeGreaterThan(1);

    await UpdateMaintenance(id, { rrule: oneTime, start_date_time: seconds("2026-07-10T09:00:00Z") });

    expect(await eventRows(id)).toMatchObject([
      { start_date_time: seconds("2026-07-10T09:00:00Z"), status: "SCHEDULED" },
    ]);
  });

  it.each([
    ["the start stays the same", {}, []],
    ["the new start is later", { start_date_time: seconds("2026-07-10T09:00:00Z") }, ["2026-07-10T09:00:00Z"]],
  ])(
    "leaves the event in progress alone when a recurring maintenance becomes one-time and %s",
    async (_name, change, added) => {
      const id = await createMaintenance("2026-06-01T11:50:00Z", "FREQ=DAILY");
      await hourlyRun("2026-07-06T11:00:00Z");
      setClock("2026-07-06T12:00:00Z");
      await UpdateMaintenanceEventStatuses();
      const today = (await eventRows(id)).find((event) => event.status === "ONGOING");
      await AddMaintenanceUpdate(today.id, "Still working");

      await UpdateMaintenance(id, { rrule: oneTime, ...change });
      // The new duration is for the one-time event, not for the event in progress
      await UpdateMaintenance(id, { duration_seconds: 2 * HOUR });

      const { id: eventId, start_date_time, end_date_time } = today;
      expect(await eventRows(id)).toMatchObject([
        { id: eventId, start_date_time, end_date_time, status: "ONGOING" },
        ...added.map((start) => ({ start_date_time: seconds(start), end_date_time: seconds(start) + 2 * HOUR })),
      ]);
      expect(await GetMaintenanceUpdates(id)).toMatchObject([{ event_id: eventId, message: "Still working" }]);
    },
  );

  describe("after a daily maintenance became one-time during today's event", () => {
    const later = seconds("2026-07-10T09:00:00Z");
    let id: number;
    let today: { id: number; start_date_time: number; end_date_time: number };
    let planned: { id: number };

    beforeEach(async () => {
      id = await createMaintenance("2026-06-01T11:50:00Z", "FREQ=DAILY");
      await hourlyRun("2026-07-06T11:00:00Z");
      setClock("2026-07-06T12:00:00Z");
      await UpdateMaintenanceEventStatuses();
      await UpdateMaintenance(id, { rrule: oneTime, start_date_time: later });
      [today, planned] = await eventRows(id);
    });

    it("a new date after a cancellation leaves today's event alone", async () => {
      await knex("maintenances_events").where({ id: planned.id }).update({ status: "CANCELLED" });

      await UpdateMaintenance(id, { start_date_time: later + DAY });

      expect(await eventRows(id)).toMatchObject([
        { ...today, updated_at: expect.anything() },
        { id: planned.id, status: "CANCELLED" },
        { start_date_time: later + DAY, status: "SCHEDULED" },
      ]);
    });

    it.each([
      ["the same start as", 0],
      ["a time during", 600],
    ])("a new date at %s today's event keeps both events and their updates", async (_name, offset) => {
      await AddMaintenanceUpdate(today.id, "For today");
      await AddMaintenanceUpdate(planned.id, "For the plan");

      await UpdateMaintenance(id, { start_date_time: today.start_date_time + offset });

      const starts = Object.fromEntries((await eventRows(id)).map((event) => [event.id, event.start_date_time]));
      expect(starts).toEqual({
        [today.id]: today.start_date_time,
        [planned.id]: today.start_date_time + offset,
      });
      expect(await GetMaintenanceUpdates(id)).toHaveLength(2);
    });

    it("a new date at today's start moves the planned event, also when its start was changed on its own", async () => {
      await UpdateMaintenanceEvent(planned.id, { start_date_time: later + DAY, end_date_time: later + DAY + HOUR });
      await AddMaintenanceUpdate(planned.id, "For the plan");

      await UpdateMaintenance(id, { start_date_time: today.start_date_time });

      expect(await eventRows(id)).toMatchObject([
        { id: today.id, start_date_time: today.start_date_time },
        { id: planned.id, start_date_time: today.start_date_time },
      ]);
      expect(await GetMaintenanceUpdates(id)).toMatchObject([{ message: "For the plan" }]);
    });

    it("a second change moves the planned event again, not today's event with the same start", async () => {
      await UpdateMaintenance(id, { start_date_time: today.start_date_time });

      await UpdateMaintenance(id, { start_date_time: later });

      expect(await eventRows(id)).toMatchObject([
        { id: today.id, start_date_time: today.start_date_time },
        { id: planned.id, start_date_time: later },
      ]);
    });

    it("a new duration changes the planned event, also when its start was changed on its own", async () => {
      await UpdateMaintenanceEvent(planned.id, { start_date_time: later + DAY, end_date_time: later + DAY + HOUR });

      await UpdateMaintenance(id, { duration_seconds: 2 * HOUR });

      expect(await eventRows(id)).toMatchObject([
        { ...today, updated_at: expect.anything() },
        { id: planned.id, start_date_time: later, end_date_time: later + 2 * HOUR },
      ]);
    });
  });

  it("a new date after a cancellation leaves a separate event alone", async () => {
    const id = await createMaintenance("2026-07-10T14:00:00Z", oneTime);
    const [event] = await eventRows(id);
    const start = seconds("2026-07-12T14:00:00Z");
    const added = await db.createMaintenanceEvent({
      maintenance_id: id,
      start_date_time: start,
      end_date_time: start + HOUR,
    });
    await knex("maintenances_events").where({ id: event.id }).update({ status: "CANCELLED" });

    await UpdateMaintenance(id, { start_date_time: start + DAY });

    expect(await eventRows(id)).toMatchObject([
      { id: event.id, status: "CANCELLED" },
      { id: added.id, start_date_time: start },
      { start_date_time: start + DAY, status: "SCHEDULED" },
    ]);
  });

  it("deletes no other event of the maintenance, also with the same start", async () => {
    const id = await createMaintenance("2026-07-10T14:00:00Z", oneTime);
    const [event] = await eventRows(id);
    const window = (day: string) => ({ start_date_time: seconds(day), end_date_time: seconds(day) + HOUR });
    const add = (day: string) => db.createMaintenanceEvent({ maintenance_id: id, ...window(day) });
    const added = [await add("2026-07-10T14:00:00Z"), await add("2026-07-11T14:00:00Z")];
    for (const { id: eventId } of [event, ...added]) await AddMaintenanceUpdate(eventId, "News");

    await UpdateMaintenance(id, { duration_seconds: 2 * HOUR });
    await UpdateMaintenance(id, { start_date_time: seconds("2026-07-12T14:00:00Z") });

    expect(await eventRows(id)).toHaveLength(3);
    expect(await GetMaintenanceUpdates(id)).toHaveLength(3);
  });

  it("keeps the event at the new start when no event is at the old one", async () => {
    const id = await createMaintenance("2026-07-10T14:00:00Z", oneTime);
    const [event] = await eventRows(id);
    const window = (day: string) => ({ start_date_time: seconds(day), end_date_time: seconds(day) + HOUR });
    const added = await db.createMaintenanceEvent({ maintenance_id: id, ...window("2026-07-11T14:00:00Z") });
    await UpdateMaintenanceEvent(event.id, window("2026-07-12T14:00:00Z"));

    await UpdateMaintenance(id, { start_date_time: seconds("2026-07-12T14:00:00Z") });

    expect(await eventRows(id)).toMatchObject([
      { id: added.id, start_date_time: seconds("2026-07-11T14:00:00Z") },
      { id: event.id, start_date_time: seconds("2026-07-12T14:00:00Z") },
    ]);
  });

  it("keeps an event that was moved on its own, when the new duration is already over", async () => {
    const id = await createMaintenance("2026-07-06T14:00:00Z", oneTime);
    const [before] = await eventRows(id);
    const times = { start_date_time: seconds("2026-07-06T15:00:00Z"), end_date_time: seconds("2026-07-06T16:00:00Z") };
    await UpdateMaintenanceEvent(before.id, times);
    setClock("2026-07-06T14:10:00Z");

    await UpdateMaintenance(id, { duration_seconds: 300 });

    expect(await eventRows(id)).toMatchObject([
      { id: before.id, start_date_time: seconds("2026-07-06T14:00:00Z"), status: "COMPLETED" },
    ]);
  });

  it.each([
    ["the next event", "2026-07-04T15:00:00Z", { duration_seconds: 3 * DAY }, "2026-07-07T15:00:00Z"],
    [
      "the event in progress",
      "2026-07-01T11:50:00Z",
      { start_date_time: seconds("2026-07-06T11:55:00Z") },
      "2026-07-06T12:25:00Z",
    ],
  ])(
    "moves %s when a daily maintenance becomes one-time with a time that is in progress",
    async (_name, start, change, end) => {
      setClock("2026-07-06T11:00:00Z");
      const id = await createMaintenance(start, "FREQ=DAILY");
      setClock("2026-07-06T12:00:00Z");
      await UpdateMaintenanceEventStatuses();
      const [before] = await eventRows(id);

      await UpdateMaintenance(id, { rrule: oneTime, ...change });

      expect(await eventRows(id)).toMatchObject([{ id: before.id, status: "ONGOING", end_date_time: seconds(end) }]);
    },
  );

  it.each([
    ["has not started", "2026-07-06T13:30:00Z"],
    ["is in progress", "2026-07-06T13:50:00Z"],
  ])("keeps an event that %s and whose start was changed on its own", async (_name, now) => {
    const id = await createMaintenance("2026-07-06T14:00:00Z", oneTime);
    const [before] = await eventRows(id);
    await UpdateMaintenanceEvent(before.id, { start_date_time: seconds("2026-07-06T13:45:00Z") });
    setClock(now);
    await UpdateMaintenanceEventStatuses();

    await UpdateMaintenance(id, { duration_seconds: 2 * HOUR });

    expect(await eventRows(id)).toMatchObject([{ id: before.id, end_date_time: seconds("2026-07-06T16:00:00Z") }]);
  });

  it("creates the event again when it is deleted during the change", async () => {
    const id = await createMaintenance("2026-07-10T14:00:00Z", oneTime);
    const read = db.getMaintenanceEventsByMaintenanceId;
    vi.spyOn(db, "getMaintenanceEventsByMaintenanceId").mockImplementationOnce(async (maintenanceId) => {
      const events = await read(maintenanceId);
      await db.deleteMaintenanceEvent(events[0].id);
      return events;
    });

    await UpdateMaintenance(id, { start_date_time: seconds("2026-07-11T14:00:00Z") });

    expect(await eventRows(id)).toMatchObject([{ start_date_time: seconds("2026-07-11T14:00:00Z") }]);
  });

  it("keeps the event at the new start, with its updates, when a recurring maintenance becomes one-time", async () => {
    const id = await createMaintenance("2026-07-06T14:00:00Z", "FREQ=DAILY");
    await hourlyRun("2026-07-06T13:00:00Z");
    const [first, second] = await eventRows(id);
    await AddMaintenanceUpdate(first.id, "For the first day");
    await AddMaintenanceUpdate(second.id, "For the second day");

    await UpdateMaintenance(id, { rrule: oneTime, start_date_time: second.start_date_time });

    expect(await eventRows(id)).toMatchObject([{ id: second.id, start_date_time: second.start_date_time }]);
    expect(await GetMaintenanceUpdates(id)).toMatchObject([{ message: "For the second day" }]);
  });

  it.each(["COMPLETED", "CANCELLED"])(
    "adds no event beside a %s one at the start when a recurring maintenance becomes one-time",
    async (status) => {
      const id = await createMaintenance("2026-07-06T14:00:00Z", "FREQ=DAILY");
      await hourlyRun("2026-07-06T13:00:00Z");
      const [first] = await eventRows(id);
      await knex("maintenances_events").where({ id: first.id }).update({ status });
      setClock("2026-07-06T14:10:00Z");

      await UpdateMaintenance(id, { rrule: oneTime });

      expect(await eventRows(id)).toMatchObject([{ id: first.id, status }]);
    },
  );

  it("adds no event in the past when a recurring maintenance with an old start becomes one-time", async () => {
    const id = await createMaintenance("2026-06-01T14:00:00Z", "FREQ=DAILY");
    expect(await eventRows(id)).toMatchObject([{ start_date_time: seconds("2026-07-06T14:00:00Z") }]);

    await UpdateMaintenance(id, { rrule: oneTime });

    expect(await eventRows(id)).toEqual([]);
  });

  it("keeps its open event when it moves back to the start of a cancelled one", async () => {
    const id = await createMaintenance("2026-07-10T14:00:00Z", oneTime);
    const [cancelled] = await eventRows(id);
    await knex("maintenances_events").where({ id: cancelled.id }).update({ status: "CANCELLED" });
    await UpdateMaintenance(id, { start_date_time: seconds("2026-07-11T14:00:00Z") });
    const open = (await eventRows(id))[1];

    await UpdateMaintenance(id, { start_date_time: cancelled.start_date_time });

    expect((await eventRows(id)).map((event) => [event.id, event.status]).sort()).toEqual([
      [cancelled.id, "CANCELLED"],
      [open.id, "SCHEDULED"],
    ]);
  });

  it("sends one created notification for a schedule change when that setting is on", async () => {
    const id = await createMaintenance("2026-07-10T14:00:00Z", oneTime);
    const [event] = await eventRows(id);
    vi.mocked(subscriberQueue.push).mockClear();

    await withCreatedEmail(async () => {
      await UpdateMaintenance(id, { duration_seconds: HOUR });
    });

    expect(vi.mocked(subscriberQueue.push).mock.calls).toHaveLength(1);
    expect(vi.mocked(subscriberQueue.push).mock.calls[0][0]).toMatchObject({
      title: "Maintenance Created: Patch window",
      update_id: `maintenance_${event.id}_created`,
    });
  });
});

describe("a schedule change on a recurring maintenance", () => {
  const daily = "FREQ=DAILY";
  const start = "2026-07-06T14:00:00Z";
  const nextStart = seconds("2026-07-07T14:00:00Z");

  beforeEach(() => {
    setClock("2026-07-06T15:00:00Z");
  });

  it.each([
    ["start_date_time", { start_date_time: seconds("2026-07-06T16:00:00Z") }, seconds("2026-07-06T16:00:00Z")],
    ["rrule", { rrule: "FREQ=DAILY;INTERVAL=2" }, seconds("2026-07-08T14:00:00Z")],
    ["duration_seconds", { duration_seconds: 7200 }, nextStart],
  ])("replaces the next event when only %s changes", async (_field, change, wanted) => {
    const id = await createMaintenance(start, daily);
    const [before] = await eventRows(id);

    await UpdateMaintenance(id, change);

    const [after] = await eventRows(id);
    expect(after.start_date_time).toBe(wanted);
    expect(after.id).not.toBe(before.id);
  });

  it("does not recreate a cancelled occurrence", async () => {
    const id = await createMaintenance(start, daily);
    await knex("maintenances_events").where({ maintenance_id: id }).update({ status: "CANCELLED" });

    await UpdateMaintenance(id, { duration_seconds: 7200 });

    expect(await eventRows(id)).toMatchObject([{ start_date_time: nextStart, status: "CANCELLED" }]);
  });

  it.each([
    ["SCHEDULED, already started", "SCHEDULED", -60],
    ["READY, starting this second", "READY", 0],
    ["ONGOING", "ONGOING", -60],
    ["COMPLETED", "COMPLETED", 3600],
  ])("keeps a %s event", async (_name, status, offset) => {
    const id = await createMaintenance(start, daily);
    const kept = seconds("2026-07-06T15:00:00Z") + offset;
    await knex("maintenances_events").where({ maintenance_id: id }).update({ status, start_date_time: kept });

    await UpdateMaintenance(id, { duration_seconds: 7200 });

    const starts = (await eventRows(id)).map((event) => event.start_date_time);
    expect(starts).toContain(kept);
    expect(starts).toContain(nextStart);
  });
});

describe("the status scheduler, when an event changes after it was read", () => {
  const oneTime = "FREQ=MINUTELY;COUNT=1";
  const start = "2026-07-06T14:00:00Z";
  const push = vi.mocked(subscriberQueue.push);

  it.each([
    ["getScheduledEventsStartingSoon", "SCHEDULED", "2026-07-06T13:30:00Z"],
    ["getScheduledEventsAlreadyStarted", "SCHEDULED", "2026-07-06T14:10:00Z"],
    ["getReadyEventsInProgress", "READY", "2026-07-06T14:10:00Z"],
    ["getOngoingEventsCompleted", "ONGOING", "2026-07-06T14:40:00Z"],
  ] as const)("%s: keeps a cancellation and sends no email", async (query, status, now) => {
    setClock("2026-07-06T12:00:00Z");
    const id = await createMaintenance(start, oneTime);
    await knex("maintenances_events").where({ maintenance_id: id }).update({ status });
    setClock(now);
    push.mockReset();
    const read = db[query];
    vi.spyOn(db, query).mockImplementationOnce(async (timestamp: number, within = 0) => {
      const events = await read(timestamp, within);
      expect(events).toHaveLength(1);
      await knex("maintenances_events").where({ maintenance_id: id }).update({ status: "CANCELLED" });
      return events;
    });

    await UpdateMaintenanceEventStatuses();

    expect(await eventRows(id)).toMatchObject([{ status: "CANCELLED" }]);
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps an extension of an event that was past its end", async () => {
    setClock("2026-07-06T14:00:00Z");
    const id = await createMaintenance(start, oneTime);
    setClock("2026-07-06T14:40:00Z");
    push.mockReset();
    const read = db.getOngoingEventsCompleted;
    vi.spyOn(db, "getOngoingEventsCompleted").mockImplementationOnce(async (timestamp) => {
      const events = await read(timestamp);
      expect(events).toHaveLength(1);
      await UpdateMaintenance(id, { duration_seconds: 2 * HOUR });
      return events;
    });

    await UpdateMaintenanceEventStatuses();

    expect(await eventRows(id)).toMatchObject([{ status: "ONGOING", end_date_time: seconds("2026-07-06T16:00:00Z") }]);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("maintenance updates", () => {
  const start = "2026-07-06T11:50:00Z";
  const oneTime = "FREQ=MINUTELY;COUNT=1";
  const push = vi.mocked(subscriberQueue.push);
  const updateRows = () => knex("maintenance_updates").orderBy("id");
  let id: number;
  let eventId: number;

  beforeEach(async () => {
    setClock("2026-07-06T12:00:00Z");
    id = await createMaintenance(start, oneTime);
    eventId = (await eventRows(id))[0].id;
    push.mockReset();
  });

  it("lists the updates of every event newest first, also within one second", async () => {
    const other = await db.createMaintenanceEvent({
      maintenance_id: id,
      start_date_time: seconds("2026-07-08T12:00:00Z"),
      end_date_time: seconds("2026-07-08T13:00:00Z"),
    });
    const elsewhere = await createMaintenance(start, oneTime);
    await AddMaintenanceUpdate((await eventRows(elsewhere))[0].id, "Elsewhere");
    await AddMaintenanceUpdate(eventId, "First");
    await AddMaintenanceUpdate(eventId, "Second");
    setClock("2026-07-06T12:00:01Z");
    await AddMaintenanceUpdate(other.id, "Third");

    expect((await GetMaintenanceUpdates(id)).map((update) => [update.event_id, update.message])).toEqual([
      [other.id, "Third"],
      [eventId, "Second"],
      [eventId, "First"],
    ]);
  });

  it("lists updates for more events than one query can name", async () => {
    await AddMaintenanceUpdate(eventId, "First");
    setClock("2026-07-06T12:00:01Z");
    const other = await db.createMaintenanceEvent({ maintenance_id: id, start_date_time: 1, end_date_time: 2 });
    await AddMaintenanceUpdate(other.id, "Second");
    const unused = Array.from({ length: 70_000 }, (_, index) => 1_000_000 + index);

    const updates = await db.getMaintenanceUpdatesByEventIds([eventId, ...unused, other.id]);

    expect(updates.map((update) => update.message)).toEqual(["Second", "First"]);
  });

  it("returns the stored row with trimmed text and the time of posting", async () => {
    const update = await AddMaintenanceUpdate(eventId, "  Still **working**\n");

    expect(update).toMatchObject({
      event_id: eventId,
      message: "Still **working**",
      posted_at: seconds("2026-07-06T12:00:00Z"),
    });
    expect(await updateRows()).toEqual([update]);
  });

  it.each(["SCHEDULED", "READY", "ONGOING", "COMPLETED", "CANCELLED"])(
    "accepts an update on a %s event and does not change the event",
    async (status) => {
      await knex("maintenances_events").where({ id: eventId }).update({ status });
      const before = await eventRows(id);

      await AddMaintenanceUpdate(eventId, "News");

      expect(await updateRows()).toHaveLength(1);
      expect(await eventRows(id)).toEqual(before);
    },
  );

  it("edits the text, keeps the time of posting, and deletes", async () => {
    const kept = await AddMaintenanceUpdate(eventId, "Kept");
    const edited = await AddMaintenanceUpdate(eventId, "Typo");
    setClock("2026-07-06T12:30:00Z");

    await UpdateMaintenanceUpdate(eventId, edited.id, " Fixed ");
    expect(await updateRows()).toMatchObject([
      { id: kept.id, message: "Kept" },
      { id: edited.id, message: "Fixed", posted_at: seconds("2026-07-06T12:00:00Z") },
    ]);

    await DeleteMaintenanceUpdate(eventId, edited.id);
    expect(await updateRows()).toMatchObject([{ id: kept.id }]);
  });

  it.each(["", "  \n "])("rejects the text %j on add and on edit", async (text) => {
    const { id: updateId } = await AddMaintenanceUpdate(eventId, "Kept");
    const before = await updateRows();

    await expect(AddMaintenanceUpdate(eventId, text)).rejects.toThrow("Update message is required");
    await expect(UpdateMaintenanceUpdate(eventId, updateId, text)).rejects.toThrow("Update message is required");
    expect(await updateRows()).toEqual(before);
  });

  it("rejects an event that does not exist, and an edit or a deletion through a different event", async () => {
    const other = await createMaintenance(start, oneTime);
    const otherEvent = (await eventRows(other))[0].id;
    const { id: updateId } = await AddMaintenanceUpdate(eventId, "Kept");
    const before = await updateRows();

    await expect(AddMaintenanceUpdate(999999, "Lost")).rejects.toThrow(/999999 does not exist/);
    await expect(UpdateMaintenanceUpdate(otherEvent, updateId, "Moved")).rejects.toThrow(/does not exist/);
    await expect(DeleteMaintenanceUpdate(otherEvent, updateId)).rejects.toThrow(/does not exist/);
    expect(await updateRows()).toEqual(before);
  });

  it("emails subscribers once for an add, and not for an edit or a deletion", async () => {
    await knex("site_data").where({ key: "siteURL" }).update({ value: "https://status.example.com" });

    const update = await AddMaintenanceUpdate(eventId, "Still **working**");
    await UpdateMaintenanceUpdate(eventId, update.id, "Edited");
    await DeleteMaintenanceUpdate(eventId, update.id);

    expect(push.mock.calls).toEqual([
      [
        {
          title: "Maintenance Update: Patch window",
          update_subject: "Maintenance Update: Patch window",
          update_text: "Still **working**",
          update_id: `maintenance_${eventId}_update_${update.id}`,
          cta_url: `https://status.example.com/maintenances/${eventId}`,
          cta_text: "View Maintenance Details",
          event_type: "maintenances",
          is_maintenance: true,
          maintenance_title: "Patch window",
          maintenance_description: "",
          maintenance_monitors: "",
          maintenance_start: "Jul 6, 2026, 11:50:00 AM UTC",
          maintenance_end: "Jul 6, 2026, 12:20:00 PM UTC",
          maintenance_timezone: "UTC",
          is_maintenance_update: true,
          maintenance_update_text: "Still **working**",
        },
        { deduplication: { id: `subscriber-maintenances-update-${update.id}` } },
      ],
    ]);
  });

  it("gives the update mail the maintenance variables in the mail timezone and language, without a status flag", async () => {
    const settingsRow = await knex("site_data").where({ key: "globalMaintenanceNotificationSettings" }).first();
    const i18nRow = await knex("site_data").where({ key: "i18n" }).first();
    await knex("site_data")
      .where({ key: "globalMaintenanceNotificationSettings" })
      .update({ value: JSON.stringify({ ...JSON.parse(settingsRow.value), timezone: "Europe/Paris" }) });
    await knex("site_data")
      .where({ key: "i18n" })
      .update({ value: JSON.stringify({ ...JSON.parse(i18nRow.value), defaultLocale: "fr" }) });
    await knex("monitors").where({ tag: "patch-api" }).del();
    await knex("monitors").insert({
      tag: "patch-api",
      name: "API",
      status: "ACTIVE",
      monitor_type: "NONE",
      type_data: "{}",
      cron: "* * * * *",
      is_hidden: "NO",
    });
    await UpdateMaintenance(id, {
      description: "Read **only** mode",
      is_global: "NO",
      monitors: [{ monitor_tag: "patch-api", monitor_impact: "DOWN" }],
    });

    try {
      await AddMaintenanceUpdate(eventId, "We need *ten* more minutes");

      expect(push).toHaveBeenCalledOnce();
      const variables = push.mock.calls[0][0] as unknown as Record<string, unknown>;
      expect(variables).toMatchObject({
        update_text: "We need *ten* more minutes",
        maintenance_update_text: "We need *ten* more minutes",
        is_maintenance_update: true,
        is_maintenance: true,
        maintenance_title: "Patch window",
        maintenance_description: "Read **only** mode",
        maintenance_monitors: "API(DOWN)",
        maintenance_start: "6 juil. 2026, 13:50:00 Europe/Paris (UTC+2)",
        maintenance_end: "6 juil. 2026, 14:20:00 Europe/Paris (UTC+2)",
        maintenance_timezone: "Europe/Paris",
      });
      expect(
        Object.keys(variables).filter((name) =>
          /^is_maintenance_(created|reminder|started|completed|cancelled)$/.test(name),
        ),
      ).toEqual([]);
      expect("maintenance_starts_in_minutes" in variables).toBe(false);
    } finally {
      await knex("site_data")
        .where({ key: "globalMaintenanceNotificationSettings" })
        .update({ value: settingsRow.value });
      await knex("site_data").where({ key: "i18n" }).update({ value: i18nRow.value });
      await knex("maintenance_monitors").where({ maintenance_id: id }).del();
      await knex("monitors").where({ tag: "patch-api" }).del();
    }
  });

  it("does not mark a status mail as an update", async () => {
    await withCreatedEmail(async () => {
      await CreateMaintenance({
        title: "Patch window",
        start_date_time: seconds("2026-07-06T14:00:00Z"),
        rrule: oneTime,
        duration_seconds: 1800,
      });
    });

    expect(push).toHaveBeenCalledOnce();
    const variables = push.mock.calls[0][0] as unknown as Record<string, unknown>;
    expect(variables).toMatchObject({ is_maintenance: true, is_maintenance_created: true });
    expect("is_maintenance_update" in variables).toBe(false);
    expect("maintenance_update_text" in variables).toBe(false);
  });

  it("sends no email when the maintenance is inactive", async () => {
    await UpdateMaintenance(id, { status: "INACTIVE" });

    await AddMaintenanceUpdate(eventId, "News");

    expect(push).not.toHaveBeenCalled();
    expect(await updateRows()).toHaveLength(1);
  });

  it.each([
    ["YES", 0],
    ["NO", 1],
  ])("with a monitor whose is_hidden is %s, a maintenance that is not global sends %i emails", async (hidden, sent) => {
    await knex("monitors").where({ tag: "patch-api" }).del();
    await knex("monitors").insert({
      tag: "patch-api",
      name: "API",
      status: "ACTIVE",
      monitor_type: "NONE",
      type_data: "{}",
      cron: "* * * * *",
      is_hidden: hidden,
    });
    await UpdateMaintenance(id, {
      is_global: "NO",
      monitors: [{ monitor_tag: "patch-api", monitor_impact: "MAINTENANCE" }],
    });

    await AddMaintenanceUpdate(eventId, "News");

    expect(push).toHaveBeenCalledTimes(sent);
    expect(await updateRows()).toHaveLength(1);
    await knex("maintenance_monitors").where({ maintenance_id: id }).del();
    await knex("monitors").where({ tag: "patch-api" }).del();
  });

  it("stores the update when the email fails", async () => {
    push.mockRejectedValueOnce(new Error("Redis is down"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    await AddMaintenanceUpdate(eventId, "News");

    expect(await updateRows()).toMatchObject([{ message: "News" }]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it("keeps the updates when the duration of an ONGOING one-time event changes", async () => {
    await AddMaintenanceUpdate(eventId, "We need more time");

    await UpdateMaintenance(id, { duration_seconds: 2 * HOUR });

    expect(await eventRows(id)).toMatchObject([{ id: eventId, status: "ONGOING" }]);
    expect(await GetMaintenanceUpdates(id)).toMatchObject([{ event_id: eventId, message: "We need more time" }]);
  });

  it.each([
    ["event", () => DeleteMaintenanceEvent(eventId)],
    ["maintenance", () => DeleteMaintenance(id)],
  ])("deletes the updates with their %s", async (_name, remove) => {
    await AddMaintenanceUpdate(eventId, "News");

    await remove();

    expect(await updateRows()).toEqual([]);
  });
});
