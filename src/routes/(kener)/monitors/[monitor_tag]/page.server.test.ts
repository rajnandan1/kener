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
import { load } from "./+page.server";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;

const addMonitor = (tag: string, is_hidden: "YES" | "NO", members?: string[]) =>
  db.insertMonitor({
    tag,
    name: tag,
    status: "ACTIVE",
    is_hidden,
    monitor_type: members ? "GROUP" : "NONE",
    type_data: members ? JSON.stringify({ monitors: members.map((member) => ({ tag: member, weight: 1 })) }) : null,
  });

const loadGroup = async (canSeeHiddenMonitors: boolean) =>
  (await load({
    params: { monitor_tag: "group" },
    parent: async () => ({
      canSeeHiddenMonitors,
      isMobile: false,
      eventDisplaySettings: { showInlineEvents: false },
    }),
  } as unknown as Parameters<typeof load>[0])) as { extendedTags: string[]; groupHiddenCount: number };

describe("monitor page of a group with hidden members", () => {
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
    await addMonitor("nested", "NO", ["secret-db"]);
    await addMonitor("group", "NO", ["shown-api", "secret-api", "nested"]);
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
});
