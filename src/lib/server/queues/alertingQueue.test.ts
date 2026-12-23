import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";

vi.mock("$lib/server/db/db", async () => {
  const { default: DbImpl } = await import("$lib/server/db/dbimpl");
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

// Runs each job as soon as it is queued, so no Redis is needed.
vi.mock("./q.js", () => {
  let processJob: (job: { data: unknown }) => Promise<void>;
  return {
    default: {
      createQueue: () => ({ add: (_name: string, data: unknown) => processJob({ data }) }),
      createWorker: (_queue: unknown, processor: typeof processJob) => {
        processJob = processor;
        return { on: vi.fn(), close: vi.fn() };
      },
    },
  };
});

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock("../notification/smtps.js", () => ({ default: () => ({ sendMail }) }));

import db from "$lib/server/db/db";
import GC from "$lib/global-constants";
import { CreateMonitorAlertConfig } from "$lib/server/controllers/monitorAlertConfigController";
import { seed as seedSiteData } from "../../../../seeds/site_data";
import alertingQueue from "./alertingQueue";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const fetchMock = vi.fn();
let minute = 1_700_000_040;

async function check(status: string) {
  minute += 60;
  await knex("monitoring_data").insert({ monitor_tag: "api", timestamp: minute, status, type: GC.REALTIME });
  await alertingQueue.push("api", minute, status);
}

const posts = () => fetchMock.mock.calls.map(([url, init]) => [url, init.body]);

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (name: string) => name,
      getMigration: async (name: string) => migrations[name],
    },
  });
  await seedSiteData(knex);
  await knex("monitors").insert({ tag: "api", name: "API", status: "ACTIVE", monitor_type: "NONE", type_data: "{}" });

  const text = "{{alert_name}} {{alert_status}}";
  const triggers = [
    { trigger_type: "email", meta: { to: "oncall@example.com", from: "", email_subject: text, email_body: text } },
    { trigger_type: "webhook", meta: { url: "https://webhook.test", webhook_body: text, headers: [] } },
    { trigger_type: "discord", meta: { url: "https://discord.test", discord_body: text } },
    { trigger_type: "slack", meta: { url: "https://slack.test", slack_body: text } },
  ];
  await knex("triggers").insert(
    triggers.map(({ trigger_type, meta }) => ({
      name: trigger_type,
      trigger_type,
      trigger_status: "ACTIVE",
      trigger_meta: JSON.stringify(meta),
    })),
  );
  await CreateMonitorAlertConfig({
    monitor_tags: ["api"],
    alert_for: "STATUS",
    alert_value: GC.DOWN,
    failure_threshold: 1,
    success_threshold: 1,
    trigger_ids: await knex("triggers").orderBy("id").pluck("id"),
  });
});

beforeEach(async () => {
  await knex("monitor_alerts_v2").del();
  await knex("monitoring_data").del();
  sendMail.mockReset().mockResolvedValue({});
  fetchMock.mockReset().mockImplementation(async () => new Response("ok"));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("SMTP_HOST", "mail.test");
  vi.stubEnv("SMTP_PORT", "587");
  vi.stubEnv("SMTP_USER", "kener");
  vi.stubEnv("SMTP_PASS", "secret");
  vi.stubEnv("SMTP_FROM_EMAIL", "kener@example.com");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const toEveryWebhook = (body: string) => [
  ["https://webhook.test", body],
  ["https://discord.test", body],
  ["https://slack.test", body],
];

describe("alert notifications", () => {
  it("sends one alert to every trigger when the monitor goes down and one when it recovers", async () => {
    await check(GC.DOWN);
    await check(GC.DOWN);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(posts()).toEqual(toEveryWebhook("api TRIGGERED"));

    fetchMock.mockClear();
    await check(GC.UP);
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(posts()).toEqual(toEveryWebhook("api RESOLVED"));
  });

  it("still alerts the other triggers when the mail server refuses the email", async () => {
    sendMail.mockRejectedValue(new Error("connect ECONNREFUSED"));
    await check(GC.DOWN);
    await check(GC.DOWN);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(posts()).toEqual(toEveryWebhook("api TRIGGERED"));
  });

  it("still tells the other triggers about the recovery when the mail server refuses the email", async () => {
    await check(GC.DOWN);
    fetchMock.mockClear();
    sendMail.mockRejectedValue(new Error("connect ECONNREFUSED"));
    await check(GC.UP);
    expect(posts()).toEqual(toEveryWebhook("api RESOLVED"));
  });
});
