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
import {
  CreateMonitorAlertConfig,
  ToggleMonitorAlertConfigStatus,
  UpdateMonitorAlertConfig,
  UpdateMonitorAlertV2Status,
} from "$lib/server/controllers/monitorAlertConfigController";
import alertingQueue from "./alertingQueue";
import { seed as seedSiteData } from "../../../../seeds/site_data";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const TAG = "api";
let minute = 0;

/** Stores a result for the next minute. */
const store = async (status: string) => {
  minute += 60;
  await knex("monitoring_data").insert({
    monitor_tag: TAG,
    timestamp: minute,
    status,
    latency: 10,
    type: "REALTIME",
  });
  return minute;
};
/** Stores one result per minute and evaluates the alerts after each one, like monitorResponseQueue. */
const check = async (...statuses: string[]) => {
  for (const status of statuses) {
    await alertingQueue.push(TAG, await store(status), status);
  }
};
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
  for (const tag of [TAG, "web"]) {
    await knex("monitors").where({ tag }).del();
    await db.insertMonitor({ tag, name: tag, status: "ACTIVE", monitor_type: "API", cron: "* * * * *" } as never);
  }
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

  it("logs a webhook whose answer lacks the expected text and notifies the other triggers", async () => {
    const trigger_meta = JSON.stringify({
      url: "https://sms.example",
      webhook_body: "{}",
      webhook_response_contains: "accepted",
      headers: [],
    });
    await knex("triggers").where({ name: "Broken" }).update({ trigger_meta });

    await check("DOWN");
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      "Webhook answered HTTP 200, but the response does not contain: accepted. Response: ok",
    );
    expect(sentTo.mock.calls.flat()).toEqual([
      "https://slack.example",
      "https://sms.example",
      "https://discord.example",
    ]);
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

describe("the reads of a check", () => {
  const addAlert = async () =>
    CreateMonitorAlertConfig({
      monitor_tags: [TAG],
      alert_for: "STATUS",
      alert_value: "DOWN",
      failure_threshold: 1,
      success_threshold: 1,
      trigger_ids: [
        await addTrigger("Mail", "email", { to: "ops@example.com", from: "", email_subject: "s", email_body: "b" }),
      ],
    });

  beforeEach(() => sendEmail.mockReset());
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("do not include the monitor when it has no alert", async () => {
    const getMonitors = vi.spyOn(db, "getMonitors");

    await check("DOWN");

    expect(getMonitors).not.toHaveBeenCalled();
  });

  it("include the site data only when there is a message to send", async () => {
    await addAlert();
    const getAllSiteData = vi.spyOn(db, "getAllSiteData");

    await check("UP");
    expect(getAllSiteData).not.toHaveBeenCalled();

    await check("DOWN");
    expect(getAllSiteData).toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledOnce();
  });

  describe("that fail", () => {
    const lost = new Error("connection lost");
    // The queue runs a failed job again, without a new result.
    const again = (status: string) => alertingQueue.push(TAG, minute, status);

    beforeEach(async () => {
      await addAlert();
      vi.spyOn(console, "error").mockImplementation(() => {});
    });

    it.each([
      ["the site data cannot be read", "getAllSiteData", "getAllSiteData"],
      ["the alert cannot be saved", "insertMonitorAlertV2", "updateMonitorAlertV2Status"],
    ] as const)("run again and send each message once when %s", async (_name, onTrigger, onResolve) => {
      vi.spyOn(db, onTrigger).mockRejectedValueOnce(lost);
      await expect(check("DOWN")).rejects.toThrow(lost);
      expect(await alertStatuses()).toEqual([]);
      await again("DOWN");
      expect(await alertStatuses()).toEqual(["TRIGGERED"]);

      vi.spyOn(db, onResolve).mockRejectedValueOnce(lost);
      await expect(check("UP")).rejects.toThrow(lost);
      expect(await alertStatuses()).toEqual(["TRIGGERED"]);
      await again("UP");
      expect(await alertStatuses()).toEqual(["RESOLVED"]);
      expect(sendEmail).toHaveBeenCalledTimes(2);
    });

    it("do not run again after the alert changed", async () => {
      vi.spyOn(db, "getTriggersByIDs").mockRejectedValueOnce(lost);

      await check("DOWN");

      expect(await alertStatuses()).toEqual(["TRIGGERED"]);
      expect(console.error).toHaveBeenCalledWith("Error processing alerting job:", lost);
    });
  });
});

describe("several evaluations of one monitor at the same time", () => {
  type AlertWrite = "insertMonitorAlertV2" | "updateMonitorAlertV2Status" | "addIncidentToAlert";

  /** Stores two results and evaluates them in parallel. Both evaluations reach `write` before one of them does it. */
  const checkTwice = async (status: string, write: AlertWrite) => {
    const original = db[write] as (...args: unknown[]) => Promise<unknown>;
    let arrived = 0;
    let release = () => {};
    const both = new Promise<void>((resolve) => (release = resolve));
    const spy = vi.spyOn(db, write).mockImplementation((async (...args: unknown[]) => {
      if (++arrived === 2) release();
      await both;
      return await original(...args);
    }) as never);
    const timestamps = [await store(status), await store(status)];
    await Promise.all(timestamps.map((ts) => alertingQueue.push(TAG, ts, status)));
    spy.mockRestore();
  };
  /** Stores a result and evaluates it. `meanwhile` runs when that evaluation has decided to do `write`. */
  const checkDuring = async (status: string, write: AlertWrite, meanwhile: () => Promise<void>) => {
    const original = db[write] as (...args: unknown[]) => Promise<unknown>;
    const spy = vi.spyOn(db, write).mockImplementationOnce((async (...args: unknown[]) => {
      await meanwhile();
      return await original(...args);
    }) as never);
    await check(status);
    spy.mockRestore();
  };
  let configId: number;
  const sent = () => sendEmail.mock.calls.map(([, , variables]) => variables.alert_status);
  const incidentStates = async () => (await knex("incidents").orderBy("id")).map((incident) => incident.state);
  const commentStates = async () => (await knex("incident_comments").orderBy("id")).map((comment) => comment.state);

  beforeEach(async () => {
    for (const table of ["incident_comments", "incident_monitors", "incidents"]) await knex(table).del();
    sendEmail.mockReset();
    const config = await CreateMonitorAlertConfig({
      monitor_tags: [TAG],
      alert_for: "STATUS",
      alert_value: "DOWN",
      failure_threshold: 1,
      success_threshold: 1,
      create_incident: "YES",
      trigger_ids: [
        await addTrigger("Mail", "email", { to: "ops@example.com", from: "", email_subject: "s", email_body: "b" }),
      ],
    });
    configId = config.id;
  });

  it("creates one alert with one message and one incident", async () => {
    await checkTwice("DOWN", "insertMonitorAlertV2");

    expect(await alertStatuses()).toEqual(["TRIGGERED"]);
    expect(sent()).toEqual(["TRIGGERED"]);
    expect(await incidentStates()).toEqual(["INVESTIGATING"]);
  });

  it("resolves the alert with one message and one closure comment", async () => {
    await check("DOWN");
    await checkTwice("UP", "updateMonitorAlertV2Status");

    expect(await alertStatuses()).toEqual(["RESOLVED"]);
    expect(sent()).toEqual(["TRIGGERED", "RESOLVED"]);
    expect(await incidentStates()).toEqual(["RESOLVED"]);
    expect(await commentStates()).toEqual(["INVESTIGATING", "RESOLVED"]);
  });

  it("resolves an alert that is created after the recovery was evaluated", async () => {
    await checkDuring("DOWN", "insertMonitorAlertV2", () => check("UP"));

    expect(await alertStatuses()).toEqual(["RESOLVED"]);
    expect(sent()).toEqual(["TRIGGERED", "RESOLVED"]);
    expect(await incidentStates()).toEqual(["RESOLVED"]);
  });

  it("creates an alert for a failure that was evaluated before the recovery was stored", async () => {
    await check("DOWN");
    await checkDuring("UP", "updateMonitorAlertV2Status", () => check("DOWN"));

    expect(await alertStatuses()).toEqual(["RESOLVED", "TRIGGERED"]);
    expect(sent()).toEqual(["TRIGGERED", "RESOLVED", "TRIGGERED"]);
    expect(await incidentStates()).toEqual(["RESOLVED", "INVESTIGATING"]);
  });

  it("creates no second alert when the first one is already resolved", async () => {
    await checkDuring("DOWN", "insertMonitorAlertV2", () => check("DOWN", "UP"));

    expect(await alertStatuses()).toEqual(["RESOLVED"]);
    expect(sent()).toEqual(["TRIGGERED", "RESOLVED"]);
    expect(await incidentStates()).toEqual(["RESOLVED"]);
  });

  it("closes an incident whose alert was resolved while the incident was created", async () => {
    await checkDuring("DOWN", "addIncidentToAlert", () => check("UP"));

    expect(await alertStatuses()).toEqual(["RESOLVED"]);
    expect(sent().sort()).toEqual(["RESOLVED", "TRIGGERED"]);
    expect(await incidentStates()).toEqual(["RESOLVED"]);
    expect(await commentStates()).toEqual(["INVESTIGATING", "RESOLVED"]);
    const { id } = await knex("incidents").first();
    expect((await knex("monitor_alerts_v2").first()).incident_id).toBe(id);
  });

  it("creates no second alert when the resolved one is reopened in the dashboard", async () => {
    await check("DOWN", "UP");
    const { id } = await knex("monitor_alerts_v2").first();
    await checkDuring("DOWN", "insertMonitorAlertV2", async () => {
      await UpdateMonitorAlertV2Status(id, "TRIGGERED");
    });

    expect(await alertStatuses()).toEqual(["TRIGGERED"]);
    expect(sent()).toEqual(["TRIGGERED", "RESOLVED"]);
  });

  it("creates no alert for a config that is switched off while the evaluation is queued", async () => {
    const original = db.getMonitorAlertConfigs;
    const spy = vi.spyOn(db, "getMonitorAlertConfigs").mockImplementationOnce(async (filter) => {
      const configs = await original(filter);
      await ToggleMonitorAlertConfigStatus(configId);
      return configs;
    });
    await check("DOWN");
    spy.mockRestore();

    expect(await alertStatuses()).toEqual([]);
    expect(sent()).toEqual([]);
  });

  it("keeps the link to a monitor that stays when the config is saved", async () => {
    const links = knex("monitor_alerts_config_monitors").where({ monitor_alerts_id: configId }).orderBy("monitor_tag");
    await links.clone().update({ created_at: "2020-01-02 03:04:05" });
    const [link] = await links.clone();

    await UpdateMonitorAlertConfig({ id: configId, monitor_tags: [TAG, "web"] });
    const saved = await links.clone();
    expect(saved.map(({ monitor_tag }) => monitor_tag)).toEqual([TAG, "web"]);
    expect(saved[0]).toEqual(link);

    const inserts: string[] = [];
    const record = ({ sql }: { sql: string }) => {
      if (/^insert/i.test(sql) && sql.includes("monitor_alerts_config_monitors")) inserts.push(sql);
    };
    knex.on("query", record);
    await UpdateMonitorAlertConfig({ id: configId, monitor_tags: [TAG, "web"] });
    knex.removeListener("query", record);
    expect(inserts).toEqual([]);

    await UpdateMonitorAlertConfig({ id: configId, monitor_tags: ["web"] });
    expect((await links.clone()).map(({ monitor_tag }) => monitor_tag)).toEqual(["web"]);
  });

  it("never leaves a config without a monitor after two parallel saves", async () => {
    await db.replaceAlertConfigMonitors(configId, [TAG, "web"]);
    await Promise.all([TAG, "web"].map((tag) => db.replaceAlertConfigMonitors(configId, [tag])));

    expect(await db.getAlertConfigMonitorTags(configId)).not.toEqual([]);
  });
});
