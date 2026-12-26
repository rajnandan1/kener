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
const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("$lib/server/notification/email_notification", () => ({ default: sendEmail }));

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

describe("an alert with several triggers", () => {
  const sentTo = vi.fn();

  const addTrigger = async (name: string, trigger_type: string, meta: Record<string, unknown>) => {
    await db.createNewTrigger({
      name,
      trigger_type,
      trigger_status: "ACTIVE",
      trigger_meta: JSON.stringify(meta),
      trigger_desc: "",
    } as never);
    // PostgreSQL does not return the id of an insert.
    const { id } = await knex("triggers").where({ name }).first();
    return id;
  };

  beforeEach(async () => {
    sendEmail.mockReset();
    sentTo.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) => {
      sentTo(url);
      return new Response("ok");
    });
    const trigger_ids = [
      await addTrigger("Mail", "email", { to: "ops@example.com", from: "", email_subject: "s", email_body: "b" }),
      await addTrigger("Slack", "slack", { url: "https://slack.example", slack_body: "{}" }),
      await addTrigger("Broken", "webhook", { url: "https://broken.example", webhook_body: "{{#open}}", headers: [] }),
      await addTrigger("Discord", "discord", { url: "https://discord.example", discord_body: "{}" }),
    ];
    await CreateMonitorAlertConfig({
      monitor_tags: [TAG],
      alert_for: "STATUS",
      alert_value: "DOWN",
      failure_threshold: 1,
      success_threshold: 1,
      trigger_ids,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("notifies the other triggers when one of them fails", async () => {
    sendEmail.mockRejectedValue(new Error("connect ECONNREFUSED"));

    await check("DOWN");
    expect(await alertStatuses()).toEqual(["TRIGGERED"]);
    expect(sentTo.mock.calls.flat()).toEqual(["https://slack.example", "https://discord.example"]);

    sentTo.mockReset();
    await check("UP");
    expect(await alertStatuses()).toEqual(["RESOLVED"]);
    expect(sentTo.mock.calls.flat()).toEqual(["https://slack.example", "https://discord.example"]);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  const setStatus = (trigger_status: string | null, ...names: string[]) =>
    knex("triggers").whereIn("name", names).update({ trigger_status });

  it("sends nothing through a trigger that is switched off", async () => {
    await setStatus("INACTIVE", "Mail", "Slack");

    await check("DOWN");
    expect(sentTo.mock.calls.flat()).toEqual(["https://discord.example"]);

    sentTo.mockReset();
    await check("UP");
    expect(await alertStatuses()).toEqual(["RESOLVED"]);
    expect(sentTo.mock.calls.flat()).toEqual(["https://discord.example"]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("sends nothing through a trigger that is switched off while an earlier one sends", async () => {
    vi.stubGlobal("fetch", async (url: string) => {
      sentTo(url);
      await setStatus("INACTIVE", "Discord");
      return new Response("ok");
    });

    await check("DOWN");
    expect(sentTo.mock.calls.flat()).toEqual(["https://slack.example"]);
  });

  it("notifies a trigger whose status is NULL", async () => {
    await setStatus(null, "Slack");

    await check("DOWN");
    expect(sentTo.mock.calls.flat()).toContain("https://slack.example");
  });

  it("creates and resolves an alert whose triggers are all switched off", async () => {
    await setStatus("INACTIVE", "Mail", "Slack", "Broken", "Discord");

    await check("DOWN");
    expect(await alertStatuses()).toEqual(["TRIGGERED"]);
    await check("UP");
    expect(await alertStatuses()).toEqual(["RESOLVED"]);
    expect(sentTo).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
