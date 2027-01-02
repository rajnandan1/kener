import { beforeAll, describe, expect, it, vi } from "vitest";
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

import db from "$lib/server/db/db";
import { GetPageDashboardData } from "$lib/server/controllers/dashboardController";
import { load } from "./+page.server";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;

const addMonitor = (tag: string, is_hidden: string, typeData?: unknown, status = "ACTIVE") =>
  db.insertMonitor({
    tag,
    name: tag,
    status,
    is_hidden,
    monitor_type: typeData === undefined ? "NONE" : "GROUP",
    type_data: typeData === undefined ? null : JSON.stringify(typeData),
  });

const members = (...tags: unknown[]) => ({ monitors: tags.map((tag) => ({ tag, weight: 1 })) });

// One group per row. A group's members are "shown-api" and the row's reference, unless the row has no list.
const withShown = (...tags: unknown[]) => members("shown-api", ...tags);
const CASES: { name: string; typeData: unknown; visible?: string[]; hidden?: number }[] = [
  { name: "the exact hidden tag", typeData: withShown("secret-api"), hidden: 1 },
  { name: "another case", typeData: withShown("SECRET-API") },
  { name: "spaces around the tag", typeData: withShown(" secret-api ") },
  { name: "two tags in one string", typeData: withShown("secret-api,shown-api") },
  { name: "an accented letter", typeData: withShown("sécret-api") },
  { name: "a number", typeData: withShown(7) },
  { name: "true", typeData: withShown(true) },
  { name: "an object", typeData: withShown({ name: "x" }) },
  { name: "an array", typeData: withShown(["secret-api"]) },
  { name: "a null member", typeData: { monitors: [{ tag: "shown-api" }, null] } },
  { name: "a member without a tag", typeData: withShown(undefined) },
  { name: "an empty tag", typeData: withShown("") },
  { name: "a duplicate visible member", typeData: withShown("shown-api") },
  { name: "an unknown tag", typeData: withShown("no-such-monitor") },
  { name: "a zero byte in the tag", typeData: withShown("secret-api\u0000") },
  { name: "an inactive visible member", typeData: withShown("inactive-api") },
  { name: "an inactive hidden member", typeData: withShown("secret-inactive") },
  { name: "a member with is_hidden in lower case", typeData: withShown("secret-lower"), hidden: 1 },
  { name: "no monitors key", typeData: {}, visible: [] },
  { name: "monitors as a string", typeData: { monitors: "secret-api" }, visible: [] },
  { name: "monitors as an object", typeData: { monitors: { tag: "secret-api" } }, visible: [] },
];
const groupTag = (index: number) => `case-${index}`;

const loadGroup = async (canSeeHiddenMonitors: boolean, monitor_tag = "group") =>
  (await load({
    params: { monitor_tag },
    parent: async () => ({
      canSeeHiddenMonitors,
      isMobile: false,
      eventDisplaySettings: { showInlineEvents: false },
    }),
  } as unknown as Parameters<typeof load>[0])) as { extendedTags: string[]; groupHiddenCount: number };

// A status page that lists one group, read by a viewer who cannot see hidden monitors.
const loadStatusPage = async (tag: string) => {
  const page_path = `page-${tag}`;
  await knex("pages").where({ page_path }).del();
  await knex("pages").insert({ page_path, page_title: tag, page_header: tag });
  const { id } = await knex("pages").where({ page_path }).first("id");
  await knex("pages_monitors").insert({ page_id: id, monitor_tag: tag, position: 0 });
  const layoutData = { canSeeHiddenMonitors: false, eventDisplaySettings: { showInlineEvents: false } };
  return (await GetPageDashboardData(page_path, layoutData as Parameters<typeof GetPageDashboardData>[1]))!;
};

describe("group pages with hidden members", () => {
  beforeAll(async () => {
    const migrationSource: Knex.MigrationSource<string> = {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (file) => file.slice(file.lastIndexOf("/") + 1),
      getMigration: async (file) => migrations[file],
    };
    await knex.migrate.latest({ migrationSource });
    await knex("monitoring_data").del();
    await knex("monitors").del();

    await addMonitor("shown-api", "NO");
    await addMonitor("secret-api", "YES");
    await addMonitor("secret-db", "YES");
    await addMonitor("inactive-api", "NO", undefined, "INACTIVE");
    await addMonitor("secret-inactive", "YES", undefined, "INACTIVE");
    await addMonitor("secret-lower", "yes");
    await addMonitor("nested", "NO", members("secret-db"));
    await addMonitor("group", "NO", members("shown-api", "secret-api", "nested"));
    for (const [index, row] of CASES.entries()) await addMonitor(groupTag(index), "NO", row.typeData);
  }, 60_000);

  it("sends no hidden tag to a viewer who cannot see hidden monitors", async () => {
    const data = await loadGroup(false);

    expect(JSON.stringify(data)).not.toMatch(/secret-(api|db)/);
    expect(data.extendedTags).toEqual(["shown-api", "nested"]);
    expect(data.groupHiddenCount).toBe(1);
  });

  it("lists the hidden member for a viewer who can see hidden monitors", async () => {
    const data = await loadGroup(true);

    expect(data.extendedTags).toContain("secret-api");
    expect(data.groupHiddenCount).toBe(0);
  });

  describe.each(CASES.map((row, index) => ({ ...row, tag: groupTag(index) })))(
    "a member list with $name",
    ({ tag, visible = ["shown-api"], hidden = 0 }) => {
      it("keeps only visible monitors on the group page", async () => {
        const data = await loadGroup(false, tag);

        expect(JSON.stringify(data)).not.toMatch(/s[eé]cret/i);
        expect(data.extendedTags).toEqual(visible);
        expect(data.groupHiddenCount).toBe(hidden);
      });

      it("keeps only visible monitors on a status page", async () => {
        const data = await loadStatusPage(tag);

        expect(JSON.stringify(data)).not.toMatch(/s[eé]cret/i);
        expect(data.monitorGroupMembersByTag[tag]).toEqual(visible);
        expect(data.monitorGroupHiddenCountByTag[tag]).toBe(hidden);
      });
    },
  );
});

describe("the latest value of a monitor with a value display", () => {
  const latest = async (tag: string, value_display: unknown, latency: number | null) => {
    await db.insertMonitor({
      tag,
      name: tag,
      status: "ACTIVE",
      is_hidden: "NO",
      monitor_type: "NONE",
      type_data: null,
      monitor_settings_json: JSON.stringify({ value_display }),
    });
    const timestamp = Math.floor(Date.now() / 60_000) * 60 - 60;
    await knex("monitoring_data").insert({ monitor_tag: tag, timestamp, status: "UP", latency, type: "realtime" });
    return ((await loadGroup(false, tag)) as unknown as { monitorLastLatency: string }).monitorLastLatency;
  };

  it.each([
    ["a reading of 0 with a unit", { unit: "items" }, 0, "0 items"],
    ["a negative reading with a unit", { unit: "°C" }, -4.5, "-4.5 °C"],
    ["a reading of 0 without a unit", null, 0, ""],
    ["no reading", { unit: "items" }, null, ""],
  ])("shows %s as expected", async (name, display, latency, text) => {
    expect(await latest(name.replace(/\W+/g, "-"), display, latency)).toBe(text);
  });

  it("shows the unit and sends only the display fields", async () => {
    await db.insertMonitor({
      tag: "queue",
      name: "queue",
      status: "ACTIVE",
      is_hidden: "NO",
      monitor_type: "NONE",
      type_data: null,
      monitor_settings_json: JSON.stringify({ value_display: { unit: "items", note: "private" } }),
    });
    const timestamp = Math.floor(Date.now() / 60_000) * 60 - 60;
    await knex("monitoring_data").insert({
      monitor_tag: "queue",
      timestamp,
      status: "UP",
      latency: 42,
      type: "realtime",
    });

    expect(await loadGroup(false, "queue")).toMatchObject({
      monitorLastLatency: "42 items",
      monitorValueDisplay: { unit: "items" },
    });
  });
});

describe("the Service URL on the monitor page", () => {
  it.each([
    ["https://example.com/health?id=1", "https://example.com/health?id=1"],
    ["https://alice:s3cret@example.com/health", "https://example.com/health"],
    ["/relative/path", null],
    ["example.com", null],
    ["mailto:ops@example.com", null],
  ])("sends %s as %s", async (external_url, sent) => {
    const tag = external_url.replace(/\W+/g, "-");
    await db.insertMonitor({
      tag,
      name: tag,
      status: "ACTIVE",
      is_hidden: "NO",
      monitor_type: "NONE",
      type_data: null,
      external_url,
    });

    expect(await loadGroup(false, tag)).toMatchObject({ externalUrl: sent });
  });
});
