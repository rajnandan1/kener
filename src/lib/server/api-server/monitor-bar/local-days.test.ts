import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
vi.mock("$lib/server/cache/cache", () => ({
  getCache: async (_key: string, fetcher?: () => unknown) => (fetcher ? await fetcher() : null),
  setCache: async () => {},
  deleteCache: async () => {},
}));
vi.mock("$lib/server/queues/subscriberQueue", () => ({ default: { push: vi.fn() } }));

import db from "$lib/server/db/db";
import type { APIServerRequest } from "$lib/server/types/api-server";
import type { TimestampStatusCount } from "$lib/server/types/db";
import type { MonitorBarResponse } from "./get";
import monitorBar from "./get";
import monitorBars from "../monitor-bars/get";
import monitorDayStatus from "../monitor-day-status/post";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const TAG = "local-days";
const TIMEZONE = "America/New_York";
const at = (iso: string) => Date.parse(iso) / 1000;

const WINDOWS = [
  {
    name: "23-hour day",
    days: [
      { date: "2026-03-07", morning: "-05:00", evening: "-05:00", minutes: 1440 },
      { date: "2026-03-08", morning: "-05:00", evening: "-04:00", minutes: 1380 },
      { date: "2026-03-09", morning: "-04:00", evening: "-04:00", minutes: 1440 },
    ],
    end: at("2026-03-10T00:00:00-04:00"),
  },
  {
    name: "25-hour day",
    days: [
      { date: "2026-10-31", morning: "-04:00", evening: "-04:00", minutes: 1440 },
      { date: "2026-11-01", morning: "-04:00", evening: "-05:00", minutes: 1500 },
      { date: "2026-11-02", morning: "-05:00", evening: "-05:00", minutes: 1440 },
    ],
    end: at("2026-11-03T00:00:00-05:00"),
  },
].map((window) => ({ ...window, starts: window.days.map((day) => at(`${day.date}T00:00:00${day.morning}`)) }));

const total = (bar: TimestampStatusCount) =>
  bar.countOfUp + bar.countOfDown + bar.countOfDegraded + bar.countOfMaintenance;
const setStatus = (timestamps: number[], status: string) =>
  knex("monitoring_data").where("monitor_tag", TAG).whereIn("timestamp", timestamps).update({ status });

async function readBars(end: number, timezone?: string): Promise<MonitorBarResponse[]> {
  const params = { days: "3", endOfDayTodayAtTz: String(end), ...(timezone && { timezone }) };
  const one = await monitorBar({ query: new URLSearchParams({ tag: TAG, ...params }) } as APIServerRequest);
  const many = await monitorBars({
    query: new URLSearchParams({ tags: TAG, ...params }),
    cookies: { get: () => undefined },
  } as unknown as APIServerRequest);
  expect([one.status, many.status]).toEqual([200, 200]);
  return [await one.json(), (await many.json()).data[TAG]];
}

const clearRows = async () => {
  await knex("monitoring_data").where("monitor_tag", TAG).del();
  await knex("monitors").where("tag", TAG).del();
};

beforeAll(async () => {
  if (!process.env.TEST_DATABASE_URL) {
    await knex.migrate.latest({
      migrationSource: {
        getMigrations: async () => Object.keys(migrations).sort(),
        getMigrationName: (name: string) => name,
        getMigration: async (name: string) => migrations[name],
      },
    });
  }
  await clearRows();
  await knex("monitors").insert({
    tag: TAG,
    name: "Local days",
    status: "ACTIVE",
    is_hidden: "NO",
    monitor_type: "NONE",
    type_data: "{}",
  });
  for (const { starts, end } of WINDOWS) {
    const rows = [];
    for (let timestamp = starts[0] - 60; timestamp <= end; timestamp += 60) {
      rows.push({ monitor_tag: TAG, timestamp, status: "UP", type: "REALTIME", latency: 100 });
    }
    await knex.batchInsert("monitoring_data", rows, 150);
  }
});

afterAll(async () => {
  await clearRows();
  await knex.destroy();
});

describe.each(WINDOWS)("status bars around a $name", ({ days, starts, end }) => {
  const minutes = days.map((day) => day.minutes);
  const allMinutes = minutes.reduce((sum, count) => sum + count, 0);

  it("starts each bar at local midnight and counts each check once", async () => {
    for (const bars of await readBars(end, TIMEZONE)) {
      expect(bars.uptimeData.map((bar) => bar.ts)).toEqual(starts);
      expect(bars.uptimeData.map(total)).toEqual(minutes);
      expect([bars.fromTimeStamp, bars.toTimeStamp]).toEqual([starts[0], end - 1]);
    }
  });

  it("puts one failed minute in the bar of its own date", async () => {
    for (const [index, day] of days.entries()) {
      for (const time of ["00:00", "00:30", "23:00", "23:59"]) {
        const timestamp = at(`${day.date}T${time}:00${time < "12:00" ? day.morning : day.evening}`);
        await setStatus([timestamp], "DOWN");
        for (const bars of await readBars(end, TIMEZONE)) {
          const expected = days.map((_, i) => (i === index ? 1 : 0));
          expect(
            bars.uptimeData.map((bar) => bar.countOfDown),
            `${day.date} ${time}`,
          ).toEqual(expected);
        }
        await setStatus([timestamp], "UP");
      }
    }
  });

  it("gives the uptime of the whole window", async () => {
    const failed = Array.from({ length: 426 }, (_, i) => starts[0] + i * 600);
    await setStatus(failed, "DOWN");
    const [{ up }] = await knex("monitoring_data")
      .where({ monitor_tag: TAG, status: "UP" })
      .whereBetween("timestamp", [starts[0], end - 1])
      .count({ up: "*" });
    for (const bars of await readBars(end, TIMEZONE)) {
      expect(Number(bars.uptime)).toBeCloseTo((Number(up) / allMinutes) * 100, 3);
      expect(bars.avgLatency).toBe("100ms");
    }
    await setStatus(failed, "UP");
  });

  it("returns each minute of a day for the day popup", async () => {
    const [bars] = await readBars(end, TIMEZONE);
    const ends = [...bars.uptimeData.slice(1).map((bar) => bar.ts), bars.toTimeStamp + 1];
    for (const [index, bar] of bars.uptimeData.entries()) {
      const res = await monitorDayStatus({
        body: { tag: TAG, startOfDayTodayAtTz: bar.ts, nowAtTz: ends[index] - 60 },
        cookies: { get: () => undefined },
      } as unknown as APIServerRequest);
      expect((await res.json()).minutes).toHaveLength(minutes[index]);
    }
  });

  it.each([undefined, "", "Etc/Unknown", "Not/AZone", "x".repeat(5000)])(
    "keeps 24-hour steps without a timezone it can resolve (%#)",
    async (timezone) => {
      for (const bars of await readBars(end, timezone)) {
        expect(bars.uptimeData.map((bar) => bar.ts)).toEqual([3, 2, 1].map((day) => end - day * 86400));
        expect([bars.fromTimeStamp, bars.toTimeStamp]).toEqual([end - 3 * 86400, end - 1]);
      }
    },
  );
});
