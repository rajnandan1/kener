import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import knex, { type Knex } from "knex";
import { MaintenancesRepository } from "./maintenances";

describe("MaintenancesRepository public maintenance lists with a hidden monitor", () => {
  const ts = 1000;
  let db: Knex;
  let repo: MaintenancesRepository;

  const summarize = (events: Awaited<ReturnType<MaintenancesRepository["getAllGlobalOngoingMaintenanceEvents"]>>) =>
    events.map((event) => ({ id: event.id, monitors: event.monitors.map((m) => m.monitor_tag) }));

  beforeAll(async () => {
    db = knex({
      client: "better-sqlite3",
      connection: { filename: ":memory:" },
      useNullAsDefault: true,
    });

    await db.schema.createTable("monitors", (table) => {
      table.string("tag").primary();
      table.string("name").notNullable();
      table.string("image");
      table.string("is_hidden").defaultTo("NO").notNullable();
    });
    await db.schema.createTable("maintenances", (table) => {
      table.integer("id").primary();
      table.string("title").notNullable();
      table.string("description");
      table.string("status").defaultTo("ACTIVE");
      table.string("is_global").defaultTo("NO");
    });
    await db.schema.createTable("maintenances_events", (table) => {
      table.integer("id").primary();
      table.integer("maintenance_id").notNullable();
      table.integer("start_date_time").notNullable();
      table.integer("end_date_time").notNullable();
      table.string("status").defaultTo("ONGOING");
      table.timestamps(true, true);
    });
    await db.schema.createTable("maintenance_monitors", (table) => {
      table.integer("maintenance_id").notNullable();
      table.string("monitor_tag").notNullable();
      table.string("monitor_impact");
    });
    await db.schema.createTable("maintenance_updates", (table) => {
      table.increments("id");
      table.integer("event_id").notNullable();
      table.text("message").notNullable();
      table.integer("posted_at").notNullable();
    });

    await db("monitors").insert([
      { tag: "api", name: "Public API", is_hidden: "NO" },
      { tag: "billing-db", name: "Billing DB", is_hidden: "YES" },
    ]);
    await db("maintenances").insert([
      { id: 1, title: "Global, no monitors", is_global: "YES" },
      { id: 2, title: "Global, hidden monitor only", is_global: "YES" },
      { id: 3, title: "Global, visible and hidden monitors", is_global: "YES" },
      { id: 4, title: "Not global, hidden monitor only", is_global: "NO" },
      { id: 5, title: "Not global, visible monitor only", is_global: "NO" },
    ]);
    await db("maintenances_events").insert([
      { id: 11, maintenance_id: 1, start_date_time: 900, end_date_time: 2000 },
      { id: 12, maintenance_id: 2, start_date_time: 800, end_date_time: 2000 },
      { id: 13, maintenance_id: 3, start_date_time: 700, end_date_time: 2000 },
      { id: 14, maintenance_id: 4, start_date_time: 600, end_date_time: 2000 },
      { id: 15, maintenance_id: 5, start_date_time: 500, end_date_time: 2000 },
    ]);
    await db("maintenances_events").insert([
      { id: 16, maintenance_id: 4, start_date_time: 1500, end_date_time: 1600, status: "SCHEDULED" },
      { id: 17, maintenance_id: 5, start_date_time: 1500, end_date_time: 1600, status: "SCHEDULED" },
      { id: 18, maintenance_id: 4, start_date_time: 100, end_date_time: 200, status: "COMPLETED" },
      { id: 19, maintenance_id: 5, start_date_time: 100, end_date_time: 200, status: "COMPLETED" },
    ]);
    await db("maintenances").insert([
      { id: 6, title: "Not global, no monitors", is_global: "NO" },
      { id: 7, title: "Not global, deleted monitor only", is_global: "NO" },
    ]);
    await db("maintenances_events").insert([
      { id: 20, maintenance_id: 6, start_date_time: 300, end_date_time: 400, status: "COMPLETED" },
      { id: 21, maintenance_id: 7, start_date_time: 300, end_date_time: 400, status: "COMPLETED" },
    ]);
    await db("maintenance_monitors").insert([
      { maintenance_id: 7, monitor_tag: "deleted-monitor", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 2, monitor_tag: "billing-db", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 3, monitor_tag: "api", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 3, monitor_tag: "billing-db", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 4, monitor_tag: "billing-db", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 5, monitor_tag: "api", monitor_impact: "MAINTENANCE" },
    ]);

    repo = new MaintenancesRepository(db);
  });

  afterAll(async () => {
    await db.destroy();
  });

  it("returns a global maintenance event that has no linked monitors", async () => {
    const events = summarize(await repo.getAllGlobalOngoingMaintenanceEvents(ts));
    expect(events).toContainEqual({ id: 11, monitors: [] });
  });

  it("keeps a global maintenance event linked only to hidden monitors, with an empty monitor list", async () => {
    const events = summarize(await repo.getAllGlobalOngoingMaintenanceEvents(ts));
    expect(events).toContainEqual({ id: 12, monitors: [] });
  });

  it("never lists a hidden monitor", async () => {
    expect(summarize(await repo.getAllGlobalOngoingMaintenanceEvents(ts))).toContainEqual({
      id: 13,
      monitors: ["api"],
    });
    expect(summarize(await repo.getAllGlobalOngoingMaintenanceEvents(ts, ["api", "billing-db"]))).toEqual([
      { id: 13, monitors: ["api"] },
      { id: 15, monitors: ["api"] },
    ]);
  });

  it("returns each event with only its own updates, newest first", async () => {
    await db("maintenance_updates").insert([
      { event_id: 13, message: "First", posted_at: 900 },
      { event_id: 15, message: "Other event", posted_at: 950 },
      { event_id: 14, message: "Hidden event", posted_at: 960 },
      { event_id: 13, message: "Second", posted_at: 900 },
      { event_id: 13, message: "Third", posted_at: 910 },
    ]);
    try {
      const events = await repo.getOngoingMaintenanceEventsForMonitorList(ts, ["api", "billing-db"]);
      const messages = events.map((event) => [event.id, event.updates.map((update) => update.message)]);
      expect(Object.fromEntries(messages)).toEqual({
        11: [],
        12: [],
        13: ["Third", "Second", "First"],
        15: ["Other event"],
      });
    } finally {
      await db("maintenance_updates").del();
    }
  });

  it("with a tags filter, returns only events linked to a requested monitor that is not hidden", async () => {
    expect(await repo.getAllGlobalOngoingMaintenanceEvents(ts, ["billing-db"])).toEqual([]);
    expect(summarize(await repo.getAllGlobalOngoingMaintenanceEvents(ts, ["api"]))).toEqual([
      { id: 13, monitors: ["api"] },
      { id: 15, monitors: ["api"] },
    ]);
  });

  it("does not match an event through a hidden monitor, even when its tag is requested", async () => {
    const tags = ["api", "billing-db"];
    expect(summarize(await repo.getOngoingMaintenanceEventsForMonitorList(ts, tags))).toEqual([
      { id: 11, monitors: [] },
      { id: 12, monitors: [] },
      { id: 13, monitors: ["api"] },
      { id: 15, monitors: ["api"] },
    ]);
    expect(summarize(await repo.getUpcomingMaintenanceEventsForMonitorList(ts, tags, 5, 1))).toEqual([
      { id: 17, monitors: ["api"] },
    ]);
    expect(summarize(await repo.getPastMaintenanceEventsForMonitorList(ts, tags, 5, 1))).toEqual([
      { id: 19, monitors: ["api"] },
    ]);
  });

  it("lists an event on the site-wide events page only when it is global or affects a monitor that is not hidden", async () => {
    const events = await repo.getMaintenanceEventsForEventsByDateRange(0, 2000);
    expect(summarize(events)).toEqual([
      { id: 17, monitors: ["api"] },
      { id: 11, monitors: [] },
      { id: 12, monitors: [] },
      { id: 13, monitors: ["api"] },
      { id: 15, monitors: ["api"] },
      { id: 19, monitors: ["api"] },
    ]);
  });

  it("does not match an event on a page's events list through a hidden monitor", async () => {
    expect(
      summarize(await repo.getMaintenanceEventsForEventsByDateRange(0, 2000, ["api", "billing-db"])).map((e) => e.id),
    ).toEqual([17, 11, 12, 13, 15, 19]);
    const billingOnly = await repo.getMaintenanceEventsForEventsByDateRange(0, 2000, ["billing-db"]);
    expect(billingOnly.map((event) => event.id)).toEqual([11, 12, 13]);
  });

  it("limits by distinct upcoming maintenance events rather than joined monitor rows (#973)", async () => {
    await db("monitors").insert({ tag: "web", name: "Public Web", is_hidden: "NO" });
    await db("maintenances").insert([
      { id: 101, title: "Near multi-monitor maintenance", is_global: "NO" },
      { id: 102, title: "Far future maintenance (45d)", is_global: "NO" },
    ]);
    await db("maintenance_monitors").insert([
      { maintenance_id: 101, monitor_tag: "api", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 101, monitor_tag: "web", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 102, monitor_tag: "api", monitor_impact: "MAINTENANCE" },
    ]);
    await db("maintenances_events").insert([
      { id: 201, maintenance_id: 101, start_date_time: ts + 86400, end_date_time: ts + 90000, status: "SCHEDULED" },
      {
        id: 202,
        maintenance_id: 102,
        start_date_time: ts + 45 * 86400,
        end_date_time: ts + 45 * 86400 + 3600,
        status: "SCHEDULED",
      },
    ]);

    try {
      // Event 17 is at ts + 500 (1 monitor), event 201 is at ts + 86400 (2 monitors),
      // event 202 is at ts + 45d (1 monitor): total 4 monitor rows across 3 events.
      // A limit of 3 events must still include the 45-day event and both monitors of 201.
      const events = await repo.getUpcomingMaintenanceEventsForMonitorList(ts, ["api", "web"], 3, 90);
      expect(summarize(events)).toEqual([
        { id: 17, monitors: ["api"] },
        { id: 201, monitors: ["api", "web"] },
        { id: 202, monitors: ["api"] },
      ]);
    } finally {
      await db("maintenances_events").whereIn("id", [201, 202]).del();
      await db("maintenance_monitors").whereIn("maintenance_id", [101, 102]).del();
      await db("maintenances").whereIn("id", [101, 102]).del();
      await db("monitors").where({ tag: "web" }).del();
    }
  });

  it("past list with a limit counts events, not joined monitor rows", async () => {
    await db("monitors").insert([
      { tag: "pm-a", name: "PM A", is_hidden: "NO" },
      { tag: "pm-b", name: "PM B", is_hidden: "NO" },
      { tag: "pm-c", name: "PM C", is_hidden: "NO" },
    ]);
    await db("maintenances").insert([
      { id: 301, title: "A: three monitors", is_global: "NO" },
      { id: 302, title: "B: one monitor", is_global: "NO" },
    ]);
    await db("maintenance_monitors").insert([
      { maintenance_id: 301, monitor_tag: "pm-a", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 301, monitor_tag: "pm-b", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 301, monitor_tag: "pm-c", monitor_impact: "MAINTENANCE" },
      { maintenance_id: 302, monitor_tag: "pm-a", monitor_impact: "MAINTENANCE" },
    ]);
    await db("maintenances_events").insert([
      { id: 301, maintenance_id: 301, start_date_time: 100, end_date_time: 950, status: "COMPLETED" },
      { id: 302, maintenance_id: 302, start_date_time: 100, end_date_time: 700, status: "COMPLETED" },
    ]);

    const tags = ["pm-a", "pm-b", "pm-c"];
    const past = async (limit: number) =>
      (await repo.getPastMaintenanceEventsForMonitorList(ts, tags, limit, 1)).map((event) => ({
        id: event.id,
        monitors: event.monitors.map((m) => m.monitor_tag).sort(),
      }));
    try {
      expect(await past(2)).toEqual([
        { id: 301, monitors: ["pm-a", "pm-b", "pm-c"] },
        { id: 302, monitors: ["pm-a"] },
      ]);
      expect(await past(1)).toEqual([{ id: 301, monitors: ["pm-a", "pm-b", "pm-c"] }]);
    } finally {
      await db("maintenances_events").whereIn("id", [301, 302]).del();
      await db("maintenance_monitors").whereIn("maintenance_id", [301, 302]).del();
      await db("maintenances").whereIn("id", [301, 302]).del();
      await db("monitors").whereIn("tag", ["pm-a", "pm-b", "pm-c"]).del();
    }
  });

  it("runs the upcoming and past lists as one SQL statement each, and one more for the updates", async () => {
    let queries = 0;
    const countQuery = () => {
      queries += 1;
    };
    db.on("query", countQuery);
    try {
      queries = 0;
      const upcoming = await repo.getUpcomingMaintenanceEventsForMonitorList(ts, ["api"], 5, 1);
      expect(queries).toBe(2);
      expect(upcoming.map((event) => event.id)).toEqual([17]);

      queries = 0;
      const past = await repo.getPastMaintenanceEventsForMonitorList(ts, ["api"], 5, 1);
      expect(queries).toBe(2);
      expect(past.map((event) => event.id)).toEqual([19]);
    } finally {
      db.removeListener("query", countQuery);
    }
  });
});

describe("upcoming list shows a recurring maintenance once, at its next date", () => {
  const ts = 1000;
  const day = 24 * 60 * 60;
  let db: Knex;
  let repo: MaintenancesRepository;

  const addMaintenance = async (id: number, tags: string[], isGlobal = "NO") => {
    await db("maintenances").insert({ id, title: `Maintenance ${id}`, is_global: isGlobal });
    if (tags.length > 0) {
      await db("maintenance_monitors").insert(
        tags.map((monitor_tag) => ({ maintenance_id: id, monitor_tag, monitor_impact: "MAINTENANCE" })),
      );
    }
  };
  const addEvent = (id: number, maintenanceId: number, start: number, status = "SCHEDULED") =>
    db("maintenances_events").insert({
      id,
      maintenance_id: maintenanceId,
      start_date_time: start,
      end_date_time: start + 3600,
      status,
    });
  const upcoming = async (limit = 5) =>
    (await repo.getUpcomingMaintenanceEventsForMonitorList(ts, ["api", "web", "db"], limit, 7)).map((event) => ({
      id: event.id,
      monitors: event.monitors.map((m) => m.monitor_tag).sort(),
    }));

  beforeAll(async () => {
    db = knex({
      client: "better-sqlite3",
      connection: { filename: ":memory:" },
      useNullAsDefault: true,
    });
    await db.schema.createTable("monitors", (table) => {
      table.string("tag").primary();
      table.string("name").notNullable();
      table.string("image");
      table.string("is_hidden").defaultTo("NO").notNullable();
    });
    await db.schema.createTable("maintenances", (table) => {
      table.integer("id").primary();
      table.string("title").notNullable();
      table.string("description");
      table.string("status").defaultTo("ACTIVE");
      table.string("is_global").defaultTo("NO");
    });
    await db.schema.createTable("maintenances_events", (table) => {
      table.integer("id").primary();
      table.integer("maintenance_id").notNullable();
      table.integer("start_date_time").notNullable();
      table.integer("end_date_time").notNullable();
      table.string("status").defaultTo("ONGOING");
      table.timestamps(true, true);
    });
    await db.schema.createTable("maintenance_monitors", (table) => {
      table.integer("maintenance_id").notNullable();
      table.string("monitor_tag").notNullable();
      table.string("monitor_impact");
    });
    await db.schema.createTable("maintenance_updates", (table) => {
      table.increments("id");
      table.integer("event_id").notNullable();
      table.text("message").notNullable();
      table.integer("posted_at").notNullable();
    });
    await db("monitors").insert([
      { tag: "api", name: "API", is_hidden: "NO" },
      { tag: "web", name: "Web", is_hidden: "NO" },
      { tag: "db", name: "DB", is_hidden: "NO" },
    ]);
    repo = new MaintenancesRepository(db);
  });

  beforeEach(async () => {
    for (const table of ["maintenance_monitors", "maintenances_events", "maintenances"]) {
      await db(table).del();
    }
  });

  afterAll(async () => {
    await db.destroy();
  });

  it("lists a daily maintenance once, so a one-time maintenance is not pushed out of the limit", async () => {
    await addMaintenance(1, ["api"]);
    for (const k of [1, 2, 3, 4, 5]) await addEvent(100 + k, 1, ts + k * day);
    await addMaintenance(2, ["api"]);
    await addEvent(201, 2, ts + 2 * day + 1000);
    expect(await upcoming()).toEqual([
      { id: 101, monitors: ["api"] },
      { id: 201, monitors: ["api"] },
    ]);
  });

  it("shows the event after a cancelled next event", async () => {
    await addMaintenance(1, ["api"]);
    await addEvent(101, 1, ts + day, "CANCELLED");
    await addEvent(102, 1, ts + 2 * day);
    await addEvent(103, 1, ts + 3 * day);
    expect(await upcoming()).toEqual([{ id: 102, monitors: ["api"] }]);
  });

  it("shows the next event when it is READY", async () => {
    await addMaintenance(1, ["api"]);
    await addEvent(101, 1, ts + day, "READY");
    await addEvent(102, 1, ts + 2 * day);
    expect(await upcoming()).toEqual([{ id: 101, monitors: ["api"] }]);
  });

  it("shows the next future event while an earlier event of the same maintenance is ONGOING", async () => {
    await addMaintenance(1, ["api"]);
    await addEvent(101, 1, ts - 3600, "ONGOING");
    await addEvent(102, 1, ts + day);
    await addEvent(103, 1, ts + 2 * day);
    expect(await upcoming()).toEqual([{ id: 102, monitors: ["api"] }]);
  });

  it("shows the next future event when an earlier SCHEDULED event of the same maintenance has already started", async () => {
    await addMaintenance(1, ["api"]);
    await addEvent(101, 1, ts - 3600);
    await addEvent(102, 1, ts + day);
    await addEvent(103, 1, ts + 2 * day);
    expect(await upcoming()).toEqual([{ id: 102, monitors: ["api"] }]);
  });

  it("lists each of two recurring maintenances once", async () => {
    await addMaintenance(1, ["api"]);
    await addEvent(101, 1, ts + day);
    await addEvent(102, 1, ts + 2 * day);
    await addMaintenance(3, ["web"]);
    await addEvent(301, 3, ts + day + 100);
    await addEvent(302, 3, ts + 2 * day + 100);
    expect(await upcoming()).toEqual([
      { id: 101, monitors: ["api"] },
      { id: 301, monitors: ["web"] },
    ]);
  });

  it("lists a global recurring maintenance once, with no monitors", async () => {
    await addMaintenance(4, [], "YES");
    await addEvent(401, 4, ts + day);
    await addEvent(402, 4, ts + 2 * day);
    expect(await upcoming()).toEqual([{ id: 401, monitors: [] }]);
  });

  it("lists a recurring maintenance on three monitors once, with all three monitors", async () => {
    await addMaintenance(5, ["api", "web", "db"]);
    await addEvent(501, 5, ts + day);
    await addEvent(502, 5, ts + 2 * day);
    expect(await upcoming()).toEqual([{ id: 501, monitors: ["api", "db", "web"] }]);
  });

  it("keeps one-time maintenances in start order, as before", async () => {
    await addMaintenance(6, ["api"]);
    await addEvent(601, 6, ts + 2 * day);
    await addMaintenance(7, ["web"]);
    await addEvent(701, 7, ts + day);
    expect(await upcoming()).toEqual([
      { id: 701, monitors: ["web"] },
      { id: 601, monitors: ["api"] },
    ]);
  });

  it("keeps only the lower id when two events of one maintenance start at the same time", async () => {
    await addMaintenance(8, ["api"]);
    await addEvent(802, 8, ts + day);
    await addEvent(801, 8, ts + day);
    expect(await upcoming()).toEqual([{ id: 801, monitors: ["api"] }]);
  });
});
