import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";

// TEST_DATABASE_URL=postgresql://… or mysql://… runs this file on that engine instead of in-memory SQLite.
// Run it on its own there (npm run test:server -- <this file>): write-parity.test.ts empties the same
// tables, so two files running in parallel on one database would overwrite each other.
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

import db from "$lib/server/db/db";
import { seed as seedSiteData } from "../../../../seeds/site_data";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      // Same names as the knex CLI records, so an already migrated test database is reused
      getMigrationName: (name: string) => name.slice("/migrations/".length),
      getMigration: async (name: string) => migrations[name],
    },
  });
});

afterAll(async () => {
  await knex.destroy();
});

beforeEach(async () => {
  await knex("site_data").where({ key: "siteURL" }).del();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const storedSiteURL = async () => (await knex("site_data").where({ key: "siteURL" }).first())?.value;

describe("seed site_data siteURL", () => {
  it("stores ORIGIN as given when it has no path", async () => {
    vi.stubEnv("ORIGIN", "https://status.example.com");
    await seedSiteData(knex);
    expect(await storedSiteURL()).toBe("https://status.example.com");
  });

  it("keeps the port and drops the trailing slash", async () => {
    vi.stubEnv("ORIGIN", "https://status.example.com:8443/");
    await seedSiteData(knex);
    expect(await storedSiteURL()).toBe("https://status.example.com:8443");
  });

  it("drops the base path, which links add again", async () => {
    vi.stubEnv("ORIGIN", "http://localhost:3000/status");
    await seedSiteData(knex);
    expect(await storedSiteURL()).toBe("http://localhost:3000");
  });

  it("falls back to localhost when ORIGIN is not set", async () => {
    vi.stubEnv("ORIGIN", undefined);
    await seedSiteData(knex);
    expect(await storedSiteURL()).toBe("http://localhost:3000");
  });

  it("falls back to localhost when ORIGIN has no scheme", async () => {
    vi.stubEnv("ORIGIN", "status.example.com");
    await seedSiteData(knex);
    expect(await storedSiteURL()).toBe("http://localhost:3000");
  });

  it("keeps a Site URL that is already saved", async () => {
    await knex("site_data").insert({ key: "siteURL", value: "https://saved.example.com", data_type: "string" });
    vi.stubEnv("ORIGIN", "https://status.example.com");
    await seedSiteData(knex);
    expect(await storedSiteURL()).toBe("https://saved.example.com");
  });
});
