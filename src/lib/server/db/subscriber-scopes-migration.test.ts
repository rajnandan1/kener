import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Knex from "knex";
import type { Knex as KnexType } from "knex";
import { up } from "../../../../migrations/20261116120000_add_subscriber_scopes.js";

// TEST_DATABASE_URL=postgresql://… or mysql://… runs this file on that migrated database instead of in-memory SQLite.
// There the migration has already run, so the test only reads its result and touches only its own `scope-test-` rows.
const url = process.env.TEST_DATABASE_URL;

async function connect(): Promise<KnexType> {
  if (url) {
    process.env.DATABASE_URL = url;
    const { default: knexOb } = await import("../../../../knexfile");
    return Knex(knexOb);
  }
  const db = Knex({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true });
  await db.raw("PRAGMA foreign_keys = ON");
  // The columns of the real tables that a row needs.
  await db.schema.createTable("subscriber_users", (table) => {
    table.increments("id").primary();
    table.string("email", 255).notNullable().unique();
  });
  await db.schema.createTable("pages", (table) => {
    table.increments("id").primary();
    table.string("page_path", 255).notNullable().unique();
    table.string("page_title", 255).notNullable();
  });
  await db.schema.createTable("monitors", (table) => {
    table.increments("id").primary();
    table.string("tag", 255).notNullable().unique();
    table.string("name", 255).notNullable().unique();
  });
  return db;
}

describe("subscriber scopes migration", () => {
  let db: KnexType;
  let n = 0;
  const email = () => `scope-test-${++n}@example.com`;

  // PostgreSQL and SQLite return [{ id }], MySQL returns [id].
  async function insertId(table: string, row: object): Promise<number> {
    const [first] = await db(table).insert(row).returning("id");
    return typeof first === "object" ? first.id : first;
  }

  async function clean() {
    await db("subscriber_users").where("email", "like", "scope-test-%").del();
    await db("pages").where("page_path", "like", "/scope-test-%").del();
    await db("monitors").where("tag", "like", "scope-test-%").del();
  }

  beforeAll(async () => {
    db = await connect();
    if (url) {
      await clean();
      return;
    }
    await db("subscriber_users").insert({ email: "scope-test-existing@example.com" });
    await up(db);
  });

  afterAll(async () => {
    if (url) await clean();
    await db.destroy();
  });

  // Only SQLite can insert a subscriber before the migration runs.
  it.skipIf(url)("keeps existing subscribers and makes them site-wide", async () => {
    const [subscriber] = await db("subscriber_users")
      .where({ email: "scope-test-existing@example.com" })
      .select("is_site_wide");
    expect(subscriber.is_site_wide).toBe("YES");
  });

  it("makes new subscribers site-wide", async () => {
    const id = await insertId("subscriber_users", { email: email() });
    const [subscriber] = await db("subscriber_users").where({ id }).select("is_site_wide");
    expect(subscriber.is_site_wide).toBe("YES");
  });

  it("cascades scope rows when a page, monitor, or subscriber is deleted", async () => {
    const subscriberId = await insertId("subscriber_users", { email: email() });
    const page = () => insertId("pages", { page_path: `/scope-test-${++n}`, page_title: "Scope test" });
    const pageId = await page();
    await db("monitors").insert({ tag: "scope-test-api", name: "scope-test-api" });
    await db("subscriber_page_scopes").insert({ subscriber_user_id: subscriberId, page_id: pageId });
    await db("subscriber_monitor_scopes").insert({ subscriber_user_id: subscriberId, monitor_tag: "scope-test-api" });

    await db("pages").where({ id: pageId }).del();
    expect(await db("subscriber_page_scopes").where({ subscriber_user_id: subscriberId })).toHaveLength(0);
    await db("monitors").where({ tag: "scope-test-api" }).del();
    expect(await db("subscriber_monitor_scopes").where({ subscriber_user_id: subscriberId })).toHaveLength(0);

    await db("subscriber_page_scopes").insert({ subscriber_user_id: subscriberId, page_id: await page() });
    await db("subscriber_users").where({ id: subscriberId }).del();
    expect(await db("subscriber_page_scopes").where({ subscriber_user_id: subscriberId })).toHaveLength(0);
  });
});
