import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";
import type { Cookies, RequestEvent } from "@sveltejs/kit";

// #949: a status sent for one past minute on a NONE monitor that copies its last manual status forward.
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

const { alertingQueue, setCache } = vi.hoisted(() => ({
  alertingQueue: { push: vi.fn() },
  setCache: vi.fn(async (_key: string, _value: unknown) => {}),
}));
vi.mock("$lib/server/cache/cache", () => ({
  getCache: async (_key: string, fetcher?: () => unknown) => (fetcher ? await fetcher() : null),
  setCache,
  deleteCache: async () => {},
}));
vi.mock("$lib/server/queues/subscriberQueue", () => ({ default: { push: vi.fn() } }));
vi.mock("$lib/server/queues/alertingQueue", () => ({ default: alertingQueue }));

import db from "$lib/server/db/db";
import { GenerateSessionToken } from "$lib/server/controllers/commonController";
import { GetMonitorsParsed } from "$lib/server/controllers/monitorsController";
import NoneCall from "$lib/server/services/noneCall";
import type { NoneMonitor } from "$lib/server/types/monitor";
import { GetMinuteStartNowTimestampUTC } from "$lib/server/tool";
import { seed as seedPermissions } from "../../../../../seeds/permissions";
import { seed as seedRoles } from "../../../../../seeds/roles";
import { seed as seedSiteData } from "../../../../../seeds/site_data";
import * as manageApi from "../../../(manage)/manage/api/+server";
import * as monitorData from "./monitors/[monitor_tag]/data/+server";
import * as monitorDataPoint from "./monitors/[monitor_tag]/data/[timestamp]/+server";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const client = knex.client.config.client as string;
const SEEDED_ONCE = new Set(["knex_migrations", "knex_migrations_lock", "permissions", "roles", "roles_permissions"]);
const ADMIN_EMAIL = "admin@example.com";
let adminCookies: Cookies;

async function clearTables(): Promise<void> {
  if (client === "pg") {
    const { rows }: { rows: { tablename: string }[] } = await knex.raw(
      "select tablename from pg_tables where schemaname = current_schema()",
    );
    const names = rows.map((r) => r.tablename).filter((name) => !SEEDED_ONCE.has(name));
    await knex.raw(`truncate table ${names.map(() => "??").join(", ")} restart identity cascade`, names);
  } else if (client === "mysql2") {
    const [rows] = (await knex.raw("show tables")) as [Record<string, string>[]];
    const names = rows.map((r) => Object.values(r)[0]).filter((name) => !SEEDED_ONCE.has(name));
    await knex.transaction(async (trx) => {
      await trx.raw("set foreign_key_checks = 0");
      for (const name of names) await trx.raw("truncate table ??", [name]);
      await trx.raw("set foreign_key_checks = 1");
    });
  } else {
    const tables: { name: string }[] = await knex.raw(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%'",
    );
    for (const { name } of tables) if (!SEEDED_ONCE.has(name)) await knex(name).del();
  }
}

// Minute 0 is one hour ago.
const T0 = GetMinuteStartNowTimestampUTC() - 3600;
const at = (minute: number) => T0 + minute * 60;

type Row = [minute: number, status: string, type: string, raw_status: string | null, latency: number];
const copy = (minute: number, status: string, latency = 10): Row => [minute, status, "MANUAL", status, latency];
const direct = (minute: number, status: string, latency = 10): Row => [minute, status, "MANUAL", null, latency];
const fill = (minute: number, status: string): Row => [minute, status, "DEFAULT", null, 10];
const copies = (from: number, to: number, status: string): Row[] =>
  Array.from({ length: to - from + 1 }, (_, i) => copy(from + i, status));

const insertRows = (tag: string, rows: Row[]) =>
  knex("monitoring_data").insert(
    rows.map(([minute, status, type, raw_status, latency]) => ({
      monitor_tag: tag,
      timestamp: at(minute),
      status,
      type,
      raw_status,
      latency,
    })),
  );

const readRows = async (tag: string): Promise<Row[]> =>
  (await knex("monitoring_data").where("monitor_tag", tag).orderBy("timestamp")).map((r) => [
    (r.timestamp - T0) / 60,
    r.status,
    r.type,
    r.raw_status,
    Number(r.latency),
  ]);

type Handler = (event: RequestEvent) => Response | Promise<Response>;
const send = async (handler: Handler, tag: string, body: unknown, params: Record<string, string>) =>
  handler({
    request: new Request("http://localhost/api/v4", { method: "PATCH", body: JSON.stringify(body) }),
    locals: { monitor: (await GetMonitorsParsed({ tag }))[0] },
    params,
  } as unknown as RequestEvent);
async function patch(handler: Handler, tag: string, body: unknown, params: Record<string, string> = {}) {
  const response = await send(handler, tag, body, params);
  expect(response.status, await response.clone().text()).toBe(200);
}
const patchMinute = (tag: string, minute: number, body: Record<string, unknown>) =>
  patch(monitorDataPoint.PATCH, tag, body, { timestamp: String(at(minute)) });

async function dashboardRange(tag: string, from: number, to: number, newStatus: string) {
  const data = { monitor_tag: tag, start: at(from), end: at(to), newStatus, latency: 10, deviation: 0 };
  const response = await manageApi.POST({
    request: new Request("http://localhost/manage/api", {
      method: "POST",
      body: JSON.stringify({ action: "updateMonitoringData", data }),
    }),
    cookies: adminCookies,
  } as never);
  expect(response.status, await response.clone().text()).toBe(200);
}

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (name: string) => name.slice("/migrations/".length),
      getMigration: async (name: string) => migrations[name],
    },
  });
  await seedPermissions(knex);
  await seedRoles(knex);
});

beforeEach(async () => {
  await clearTables();
  vi.clearAllMocks();
  await seedSiteData(knex);
  await knex("users").insert({
    email: ADMIN_EMAIL,
    name: "Admin",
    password_hash: "x",
    is_active: 1,
    is_verified: 1,
  });
  const admin = (await db.getUserByEmail(ADMIN_EMAIL))!;
  await knex("users_roles").insert({ users_id: admin.id, roles_id: "admin" });
  const token = await GenerateSessionToken(admin, "x", 0);
  adminCookies = { get: (name: string) => (name === "kener-user" ? token : undefined) } as unknown as Cookies;

  const copying = JSON.stringify({ overrideWithLastKnownStatus: true });
  const monitorRow = { status: "ACTIVE", is_hidden: "NO", cron: "* * * * *", monitor_type: "NONE", type_data: copying };
  await knex("monitors").insert([
    { tag: "none", name: "None", ...monitorRow },
    { tag: "other", name: "Other", ...monitorRow },
    { tag: "plain", name: "Plain", ...monitorRow, type_data: "{}" },
    { tag: "http", name: "HTTP", ...monitorRow, monitor_type: "API" },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await knex.destroy();
});

// Holds the first write that looks for the next direct write, right after that query returns.
function pauseAfterNextWriteLookup() {
  const prototype = knex.client.constructor.prototype;
  const query = prototype._query;
  let paused = false;
  let reached!: () => void;
  let release!: () => void;
  const atPause = new Promise<void>((resolve) => (reached = resolve));
  const gate = new Promise<void>((resolve) => (release = resolve));
  vi.spyOn(prototype, "_query").mockImplementation(async function (this: unknown, ...args: unknown[]) {
    const result = await query.apply(this, args);
    if (!paused && /^select .*raw_status/i.test((args[1] as { sql: string }).sql)) {
      paused = true;
      reached();
      await gate;
    }
    return result;
  });
  return { atPause, release };
}

// Runs `other` to its end when `request` is about to write, after everything that `request` reads before that.
async function runJustBeforeTheWriteOf<T>(request: () => Promise<T>, other: () => Promise<void>): Promise<T> {
  const write = db.updateMonitoringData;
  vi.spyOn(db, "updateMonitoringData").mockImplementationOnce(async (...args) => {
    await other();
    return write(...args);
  });
  return await request();
}

// Asks the database whether a second write would have to wait. SQLite has one connection, so look at the pool.
async function writesMustWait(): Promise<boolean> {
  if (client === "better-sqlite3") return knex.client.pool.numFree() === 0;
  try {
    await knex.transaction((trx) => trx("monitors").where({ tag: "none" }).forUpdate().noWait().select("tag"));
    return false;
  } catch (error) {
    if (/lock/i.test(String(error))) return true;
    throw error;
  }
}

async function overlap(first: () => Promise<void>, second: () => Promise<void>) {
  const pause = pauseAfterNextWriteLookup();
  const a = first();
  await Promise.race([pause.atPause, a]);
  const mustWait = await writesMustWait();
  const b = second();
  // Nothing holds the second write back, so it ends before the first one goes on.
  if (!mustWait) await b;
  pause.release();
  await Promise.all([a, b]);
}

describe("a status sent for one minute on a NONE monitor that copies its last manual status", () => {
  it("reaches every later copy, the next scheduled run, the cache and alerting (#949)", async () => {
    await insertRows("none", copies(0, 9, "UP"));

    await patchMinute("none", 3, { status: "DEGRADED" });

    expect(await readRows("none")).toEqual([...copies(0, 2, "UP"), direct(3, "DEGRADED"), ...copies(4, 9, "DEGRADED")]);
    const [monitor] = await GetMonitorsParsed({ tag: "none" });
    expect(await new NoneCall(monitor as unknown as NoneMonitor).execute()).toMatchObject({ status: "DEGRADED" });
    const cached = setCache.mock.calls.find(([key]) => key.endsWith(":last_status"));
    expect(cached?.[1]).toMatchObject({ timestamp: at(9), status: "DEGRADED" });
    expect(alertingQueue.push.mock.calls).toEqual([["none", at(3), "DEGRADED"]]);
  });

  it("changes only that minute when the body has only a latency", async () => {
    await insertRows("none", copies(0, 5, "UP"));

    await patchMinute("none", 2, { latency: 500 });

    expect(await readRows("none")).toEqual([...copies(0, 1, "UP"), direct(2, "UP", 500), ...copies(3, 5, "UP")]);
  });

  it("fills the missing field of a minute without a row", async () => {
    await knex("monitors").where({ tag: "none" }).update({ default_status: "DEGRADED" });
    await insertRows("none", copies(0, 1, "UP"));

    await patchMinute("none", 2, { latency: 5 });
    await patchMinute("none", 3, { status: "DOWN" });

    expect(await readRows("none")).toEqual([...copies(0, 1, "UP"), direct(2, "DEGRADED", 5), direct(3, "DOWN", 0)]);
  });

  it.each([
    ["only a status", { status: "DOWN" }, { status: "UP", latency: null }, "DOWN", 0],
    ["no field", {}, { status: "UP", latency: null }, "UP", 0],
    ["only a latency", { latency: 77 }, { status: null, latency: 10 }, "DEGRADED", 77],
  ])("fills a NULL that the row has when the body has %s", async (_, body, stored, status, latency) => {
    await knex("monitors").where({ tag: "none" }).update({ default_status: "DEGRADED" });
    await insertRows("none", copies(0, 2, "UP"));
    await knex("monitoring_data")
      .where({ monitor_tag: "none", timestamp: at(1) })
      .update(stored);

    const response = await send(monitorDataPoint.PATCH, "none", body, { timestamp: String(at(1)) });

    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ status, latency });
    const row = await knex("monitoring_data")
      .where({ monitor_tag: "none", timestamp: at(1) })
      .first();
    expect(row).toMatchObject({ status, latency, type: "MANUAL", raw_status: null });
    // Only a status carries forward, with the latency that the row got.
    expect((await readRows("none"))[2]).toEqual("status" in body ? copy(2, status, latency) : copy(2, "UP"));
  });

  it("stops at the next direct manual write", async () => {
    await insertRows("none", [...copies(0, 5, "UP"), direct(6, "DOWN"), ...copies(7, 9, "DOWN")]);

    await patchMinute("none", 3, { status: "DEGRADED" });

    expect(await readRows("none")).toEqual([
      ...copies(0, 2, "UP"),
      direct(3, "DEGRADED"),
      ...copies(4, 5, "DEGRADED"),
      direct(6, "DOWN"),
      ...copies(7, 9, "DOWN"),
    ]);
  });

  it("stops at a direct manual write that kept the older raw_status", async () => {
    const old: Row = [6, "DOWN", "MANUAL", "UP", 10];
    await insertRows("none", [...copies(0, 5, "UP"), old, ...copies(7, 9, "DOWN")]);

    await patchMinute("none", 3, { status: "DEGRADED" });

    expect(await readRows("none")).toEqual([
      ...copies(0, 2, "UP"),
      direct(3, "DEGRADED"),
      ...copies(4, 5, "DEGRADED"),
      old,
      ...copies(7, 9, "DOWN"),
    ]);
  });

  it("rewrites the default fill", async () => {
    await insertRows("none", [fill(0, "UP"), fill(1, "UP"), fill(2, "UP")]);

    await patchMinute("none", 0, { status: "DOWN" });

    expect(await readRows("none")).toEqual([direct(0, "DOWN"), ...copies(1, 2, "DOWN")]);
  });

  it("carries again when the same minute gets another status", async () => {
    await insertRows("none", copies(0, 4, "UP"));

    await patchMinute("none", 1, { status: "DOWN" });
    await patchMinute("none", 1, { status: "DEGRADED" });

    expect(await readRows("none")).toEqual([copy(0, "UP"), direct(1, "DEGRADED"), ...copies(2, 4, "DEGRADED")]);
  });

  it("keeps incident and maintenance rows and other monitors", async () => {
    const incident: Row = [2, "DOWN", "INCIDENT", "UP", 10];
    const maintenance: Row = [3, "MAINTENANCE", "MAINTENANCE", "UP", 10];
    await insertRows("none", [copy(0, "UP"), copy(1, "UP"), incident, maintenance, copy(4, "UP")]);
    await insertRows("other", copies(0, 4, "UP"));

    await patchMinute("none", 0, { status: "DEGRADED" });

    expect(await readRows("none")).toEqual([
      direct(0, "DEGRADED"),
      copy(1, "DEGRADED"),
      incident,
      maintenance,
      copy(4, "DEGRADED"),
    ]);
    expect(await readRows("other")).toEqual(copies(0, 4, "UP"));
  });

  it.each(["INCIDENT", "MAINTENANCE"])("keeps a %s row when the body has only a latency (#1010)", async (type) => {
    const overlay = (minute: number): Row => [minute, "DEGRADED", type, "UP", 10];
    await insertRows("none", [direct(0, "UP"), overlay(1), overlay(2), overlay(3)]);

    await patchMinute("none", 2, { latency: 50 });

    expect(await readRows("none")).toEqual([direct(0, "UP"), overlay(1), [2, "DEGRADED", type, "UP", 50], overlay(3)]);
    const [monitor] = await GetMonitorsParsed({ tag: "none" });
    expect(await new NoneCall(monitor as unknown as NoneMonitor).execute(at(4))).toMatchObject({ status: "UP" });

    // A status in the body still makes the minute a manual write.
    await patchMinute("none", 3, { status: "DOWN" });

    expect((await readRows("none"))[3]).toEqual(direct(3, "DOWN", 10));
  });

  it.each([
    ["a NONE monitor without the option", "plain"],
    ["a monitor of another type", "http"],
  ])("changes only that minute on %s", async (_, tag) => {
    await insertRows(tag, [copy(0, "UP"), fill(1, "UP"), copy(2, "UP")]);

    await patchMinute(tag, 0, { status: "DOWN" });

    expect(await readRows(tag)).toEqual([direct(0, "DOWN"), fill(1, "UP"), copy(2, "UP")]);
  });
});

describe("a range write on a NONE monitor that copies its last manual status", () => {
  const onlyTheRange = [...copies(0, 1, "UP"), direct(2, "DOWN"), direct(3, "DOWN"), ...copies(4, 6, "UP")];

  it("changes only the range through the API", async () => {
    await insertRows("none", copies(0, 6, "UP"));

    await patch(monitorData.PATCH, "none", { start_ts: at(2), end_ts: at(3), status: "DOWN", latency: 10 });

    expect(await readRows("none")).toEqual(onlyTheRange);
  });

  it("changes only the range through the dashboard", async () => {
    await insertRows("none", copies(0, 6, "UP"));

    await dashboardRange("none", 2, 3, "DOWN");

    expect(await readRows("none")).toEqual(onlyTheRange);
  });

  it("changes only one minute for a range shorter than a minute", async () => {
    await insertRows("none", copies(0, 3, "UP"));

    await patch(monitorData.PATCH, "none", { start_ts: at(1), end_ts: at(1) + 30, status: "DOWN", latency: 10 });

    expect(await readRows("none")).toEqual([copy(0, "UP"), direct(1, "DOWN"), ...copies(2, 3, "UP")]);
  });
});

describe("two manual writes of one monitor that overlap", () => {
  const fourFilled = [fill(0, "UP"), fill(1, "UP"), fill(2, "UP"), fill(3, "UP")];
  const minute0 = () => patchMinute("none", 0, { status: "DOWN", latency: 50 });
  const minute2 = () => patchMinute("none", 2, { status: "UP", latency: 77 });
  // The rows are the same for both orders of two requests that run one after the other.
  const oneAfterTheOther = [direct(0, "DOWN", 50), copy(1, "DOWN", 50), direct(2, "UP", 77), copy(3, "UP", 77)];

  it.each([
    ["the earlier minute first", minute0, minute2],
    ["the later minute first", minute2, minute0],
  ])("keep both statuses, %s", async (_, first, second) => {
    await insertRows("none", fourFilled);

    await overlap(first, second);

    expect(await readRows("none")).toEqual(oneAfterTheOther);
  });

  it.each([
    ["just before it", (patchLatency: () => Promise<Response>) => runJustBeforeTheWriteOf(patchLatency, minute0)],
    [
      "while it waits",
      async (patchLatency: () => Promise<Response>) => {
        let response!: Response;
        await overlap(minute0, async () => void (response = await patchLatency()));
        return response;
      },
    ],
  ])("a latency-only write keeps the status that another write stores %s", async (_, interleave) => {
    await insertRows("none", fourFilled);

    const response = await interleave(async () =>
      send(monitorDataPoint.PATCH, "none", { latency: 77 }, { timestamp: String(at(2)) }),
    );

    expect(response.status).toBe(200);
    expect((await response.json()).data).toMatchObject({ status: "DOWN", latency: 77 });
    expect(await readRows("none")).toEqual([
      direct(0, "DOWN", 50),
      copy(1, "DOWN", 50),
      direct(2, "DOWN", 77),
      copy(3, "DOWN", 50),
    ]);
    expect(alertingQueue.push).toHaveBeenCalledWith("none", at(2), "DOWN");
  });

  it("a status-only write keeps and carries the latency that another write stores just before it", async () => {
    await insertRows("none", fourFilled);

    await runJustBeforeTheWriteOf(
      () => patchMinute("none", 1, { status: "DOWN" }),
      () => patchMinute("none", 1, { latency: 77 }),
    );

    expect(await readRows("none")).toEqual([
      fill(0, "UP"),
      direct(1, "DOWN", 77),
      copy(2, "DOWN", 77),
      copy(3, "DOWN", 77),
    ]);
  });

  it("keeps a range that the API writes during the carry", async () => {
    await insertRows("none", fourFilled);

    await overlap(minute0, () =>
      patch(monitorData.PATCH, "none", { start_ts: at(2), end_ts: at(2) + 30, status: "UP", latency: 77 }),
    );

    expect(await readRows("none")).toEqual([
      direct(0, "DOWN", 50),
      copy(1, "DOWN", 50),
      direct(2, "UP", 77),
      copy(3, "DOWN", 50),
    ]);
  });

  it("keeps a range that the dashboard writes during the carry", async () => {
    await insertRows("none", fourFilled);

    await overlap(minute0, () => dashboardRange("none", 2, 3, "UP"));

    expect(await readRows("none")).toEqual([
      direct(0, "DOWN", 50),
      copy(1, "DOWN", 50),
      direct(2, "UP"),
      direct(3, "UP"),
    ]);
  });

  // MariaDB refuses an update of rows that changed after the transaction's first plain read.
  it("does not fail when the scheduler writes a row during the carry", async () => {
    await insertRows("none", copies(0, 2, "UP"));
    const pause = pauseAfterNextWriteLookup();
    const manual = patchMinute("none", 0, { status: "DOWN" });
    await Promise.race([pause.atPause, manual]);

    const scheduled = db.insertMonitoringData({
      monitor_tag: "none",
      timestamp: at(3),
      status: "UP",
      latency: 10,
      type: "MANUAL",
      raw_status: "UP",
    });
    // MySQL, MariaDB and SQLite can hold the scheduled row until the manual write commits, so do not wait for it.
    await Promise.race([scheduled, new Promise((resolve) => setTimeout(resolve, 1000))]);
    pause.release();
    await Promise.all([manual, scheduled]);

    expect((await readRows("none")).slice(0, 3)).toEqual([direct(0, "DOWN"), ...copies(1, 2, "DOWN")]);
  });
});

describe("the timestamp of a single-minute PATCH", () => {
  it.each(["2026-12-25T10:00:00Z", "12abc", "1.5", "-60", "1e9"])(
    "returns 400 and changes no row for %s",
    async (timestamp) => {
      await insertRows("none", copies(0, 2, "UP"));

      const response = await send(monitorDataPoint.PATCH, "none", { status: "DOWN" }, { timestamp });

      expect(response.status).toBe(400);
      expect((await response.json()).error.message).toBe(
        "Timestamp must be a valid integer (UTC timestamp in seconds)",
      );
      expect(await readRows("none")).toEqual(copies(0, 2, "UP"));
    },
  );

  it("accepts seconds that are not a full minute", async () => {
    await insertRows("none", copies(0, 2, "UP"));

    await patch(monitorDataPoint.PATCH, "none", { status: "DOWN" }, { timestamp: String(at(1) + 37) });

    expect(await readRows("none")).toEqual([copy(0, "UP"), direct(1, "DOWN"), copy(2, "DOWN")]);
  });
});
