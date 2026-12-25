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

const { cache, createWorker } = vi.hoisted(() => ({ cache: new Map<string, string>(), createWorker: vi.fn() }));
vi.mock("$lib/server/cache/cache", () => ({
  getCache: async (key: string, fetcher?: () => unknown) => {
    if (!cache.has(key) && fetcher) cache.set(key, JSON.stringify(await fetcher()));
    return JSON.parse(cache.get(key) ?? "null");
  },
  setCache: async (key: string, value: unknown) => void cache.set(key, JSON.stringify(value)),
  deleteCache: async (key: string) => void cache.delete(key),
}));
vi.mock("$lib/server/queues/alertingQueue", () => ({ default: { push: vi.fn() } }));
vi.mock("$lib/server/queues/q", () => ({
  default: {
    createQueue: () => ({ upsertJobScheduler: vi.fn() }),
    createWorker: createWorker.mockReturnValue({ on: vi.fn() }),
  },
}));

import db from "$lib/server/db/db";
import GC from "$lib/global-constants";
import { GetMinuteStartNowTimestampUTC } from "$lib/server/tool";
import dailyCleanup from "$lib/server/schedulers/dailyCleanup";
import { resolveConfirmedStatus } from "$lib/server/services/confirmationThreshold";
import type { TimestampStatusCountByMonitor } from "../types/db.js";
import {
  DeleteMonitorCompletelyUsingTag,
  DeleteMonitoringData,
  GetStatusCountsByIntervalGroupedByMonitor,
  InsertMonitoringData,
  UpdateMonitoringData,
} from "./monitorsController";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;

const DAY = 86400;
const now = GetMinuteStartNowTimestampUTC();
const endOfToday = (Math.floor(now / DAY) + 1) * DAY;
const tags = ["api", "web", "no-data"];
const tenDaysAgo = now - 10 * DAY;
const countRows = vi.spyOn(db, "getStatusCountsByIntervalGroupedByMonitor");

const bars = (days = 90, end = endOfToday) =>
  GetStatusCountsByIntervalGroupedByMonitor(tags, end - days * DAY, DAY, days);

const waitOneMinute = () => {
  for (const key of cache.keys()) if (key.startsWith("status_counts_grouped:")) cache.delete(key);
};

const sorted = (rows: TimestampStatusCountByMonitor[]) =>
  [...rows].sort((a, b) => a.monitor_tag.localeCompare(b.monitor_tag) || a.ts - b.ts);

async function expectBarsToMatchTheTable(days = 90, end = endOfToday) {
  const start = end - days * DAY;
  const expected = await db.getStatusCountsByIntervalGroupedByMonitor(tags, start, DAY, days);
  expect(sorted(await bars(days, end))).toEqual(sorted(expected));
}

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
  cache.clear();
  await knex("monitoring_data").del();
  const rows = ["api", "web"].flatMap((monitor_tag) =>
    Array.from({ length: 95 * 4 }, (_, i) => ({
      monitor_tag,
      timestamp: now - i * 6 * 3600,
      status: i % 7 === 0 ? GC.DOWN : GC.UP,
      raw_status: i % 7 === 0 ? GC.DOWN : GC.UP,
      latency: 100.5 + i,
      type: GC.REALTIME,
    })),
  );
  await knex.batchInsert("monitoring_data", rows, 100);
  await bars();
  waitOneMinute();
  countRows.mockClear();
});

afterAll(async () => {
  await knex.destroy();
});

describe("status bar counts", () => {
  it.each([1, 2, 3, 30, 90])("match the table for %i days, from stored counts", async (days) => {
    await expectBarsToMatchTheTable(days);
  });

  it.each([-11 * 3600, 5.75 * 3600, 14 * 3600])("match the table for a day end %i s from UTC", async (offset) => {
    const end = endOfToday - offset;
    const inWindow = end > now + DAY ? end - DAY : end <= now ? end + DAY : end;
    await expectBarsToMatchTheTable(90, inWindow);
    waitOneMinute();
    await expectBarsToMatchTheTable(90, inWindow);
  });

  it("recount only the last 2 days once the past days are stored", async () => {
    await bars();
    const counted = countRows.mock.calls.filter(([countedTags]) => countedTags.includes("api"));
    expect(counted).toEqual([[tags, endOfToday - 2 * DAY, DAY, 2]]);
  });

  it("share the stored days between pages with different monitors", async () => {
    await GetStatusCountsByIntervalGroupedByMonitor(["web"], endOfToday - 30 * DAY, DAY, 30);
    expect(countRows.mock.calls).toEqual([[["web"], endOfToday - 2 * DAY, DAY, 2]]);
  });

  it.each([
    ["is not a multiple of 15 minutes", endOfToday - 60],
    ["has just passed", Math.floor(now / 900) * 900],
    ["is long past", endOfToday - 5 * DAY],
    ["is in the future", endOfToday + 5 * DAY],
  ])("store no past days when the day end %s", async (_name, end) => {
    cache.clear();
    await expectBarsToMatchTheTable(90, end);
    expect([...cache.keys()].filter((key) => key.startsWith("past_day_counts:"))).toEqual([]);
  });
});

describe("status bar counts follow a write to old rows", () => {
  const oldWrites: [string, () => Promise<unknown>][] = [
    [
      "an edit",
      () =>
        UpdateMonitoringData({
          monitor_tag: "api",
          start: tenDaysAgo,
          end: tenDaysAgo + 3600,
          newStatus: GC.DOWN,
          type: GC.MANUAL,
        }),
    ],
    [
      "a late check result",
      () =>
        InsertMonitoringData({
          monitor_tag: "api",
          timestamp: tenDaysAgo + 60,
          status: GC.DOWN,
          type: GC.REALTIME,
        }),
    ],
    ["a delete of a range", () => DeleteMonitoringData("api", tenDaysAgo, now)],
    ["a delete with no range", () => DeleteMonitoringData()],
    ["a deleted monitor", () => DeleteMonitorCompletelyUsingTag("api")],
    [
      "a confirmed outage that began days ago",
      async () => {
        const held = { status: GC.UP, raw_status: GC.DOWN };
        await knex("monitoring_data").where("monitor_tag", "api").where("timestamp", ">", tenDaysAgo).del();
        await knex("monitoring_data").insert(
          [3, 2].map((daysAgo) => ({
            monitor_tag: "api",
            timestamp: now - daysAgo * DAY,
            type: GC.REALTIME,
            latency: 1,
            ...held,
          })),
        );
        cache.clear();
        await bars();
        await resolveConfirmedStatus({ monitor_tag: "api", ts: now, rawStatus: GC.DOWN, threshold: 3 });
      },
    ],
    [
      "a cleanup that keeps fewer than 90 days",
      async () => {
        await knex("site_data").where("key", "dataRetentionPolicy").del();
        await knex("site_data").insert({
          key: "dataRetentionPolicy",
          value: JSON.stringify({ enabled: true, retentionDays: 30 }),
          data_type: "object",
        });
        await dailyCleanup.start();
        await createWorker.mock.calls[0][1]({});
      },
    ],
  ];

  it.each(oldWrites)("%s", async (_name, write) => {
    const before = await bars();
    await write();
    waitOneMinute();
    await expectBarsToMatchTheTable();
    expect(sorted(await bars())).not.toEqual(sorted(before));
  });

  it("even when Redis evicts the version key after the write", async () => {
    await DeleteMonitoringData("api", tenDaysAgo, now);
    await bars();
    cache.delete("past_day_counts_version");
    waitOneMinute();
    await expectBarsToMatchTheTable();
  });

  it("but a check result for the current minute keeps the stored days", async () => {
    const version = cache.get("past_day_counts_version");
    await InsertMonitoringData({ monitor_tag: "api", timestamp: now, status: GC.DOWN, type: GC.REALTIME });
    await expectBarsToMatchTheTable();
    expect(cache.get("past_day_counts_version")).toBe(version);
  });
});
