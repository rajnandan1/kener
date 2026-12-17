import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Knex from "knex";
import type { Knex as KnexType } from "knex";
import { up } from "../../../../migrations/20261116120000_add_subscriber_scopes.js";

describe("subscriber scopes migration", () => {
  let db: KnexType;

  beforeAll(async () => {
    db = Knex({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true });
    await db.raw("PRAGMA foreign_keys = ON");
    await db.schema.createTable("subscriber_users", (table) => table.increments("id").primary());
    await db.schema.createTable("pages", (table) => table.increments("id").primary());
    await db.schema.createTable("monitors", (table) => table.string("tag", 255).primary());
    await db("subscriber_users").insert({ id: 1 });
    await up(db);
  });

  afterAll(async () => {
    await db.destroy();
  });

  it("keeps existing subscribers and makes them site-wide", async () => {
    const [subscriber] = await db("subscriber_users").where({ id: 1 }).select("is_site_wide");
    expect(subscriber.is_site_wide).toBe("YES");
  });

  it("makes new subscribers site-wide", async () => {
    const [id] = await db("subscriber_users").insert({});
    const [subscriber] = await db("subscriber_users").where({ id }).select("is_site_wide");
    expect(subscriber.is_site_wide).toBe("YES");
  });

  it("cascades scope rows when a page, monitor, or subscriber is deleted", async () => {
    const [subscriberId] = await db("subscriber_users").insert({});
    const [pageId] = await db("pages").insert({});
    await db("monitors").insert({ tag: "api" });
    await db("subscriber_page_scopes").insert({ subscriber_user_id: subscriberId, page_id: pageId });
    await db("subscriber_monitor_scopes").insert({ subscriber_user_id: subscriberId, monitor_tag: "api" });

    await db("pages").where({ id: pageId }).del();
    expect(await db("subscriber_page_scopes").where({ subscriber_user_id: subscriberId })).toHaveLength(0);
    await db("monitors").where({ tag: "api" }).del();
    expect(await db("subscriber_monitor_scopes").where({ subscriber_user_id: subscriberId })).toHaveLength(0);

    await db("subscriber_page_scopes").insert({
      subscriber_user_id: subscriberId,
      page_id: (await db("pages").insert({}))[0],
    });
    await db("subscriber_users").where({ id: subscriberId }).del();
    expect(await db("subscriber_page_scopes")).toHaveLength(0);
  });
});
