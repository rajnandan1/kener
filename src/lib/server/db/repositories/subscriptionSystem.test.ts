import { afterAll, beforeAll, describe, expect, it } from "vitest";
import knex, { type Knex } from "knex";
import { up } from "../../../../../migrations/20261223130000_add_subscriber_monitor_preferences";
import { SubscriptionSystemRepository } from "./subscriptionSystem";
import { randomUUID } from "node:crypto";

describe("subscriber monitor preference storage", () => {
  let db: Knex;
  let repo: SubscriptionSystemRepository;
  let userId: number;
  let methodId: number;
  const email = `subscription-test-${randomUUID()}@example.com`;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (url && !url.startsWith("postgresql://") && !url.startsWith("mysql://")) {
      throw new Error("TEST_DATABASE_URL must use PostgreSQL or MySQL");
    }
    db = url
      ? knex({ client: url.startsWith("postgresql://") ? "pg" : "mysql2", connection: url })
      : knex({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true });
    if (!url) {
      await db.schema.createTable("subscriber_users", (table) => {
        table.increments("id");
        table.string("email");
        table.string("status");
        table.timestamps(true, true);
      });
      await db.schema.createTable("subscriber_methods", (table) => {
        table.increments("id");
        table.integer("subscriber_user_id");
        table.string("method_type");
        table.string("method_value");
        table.string("status");
        table.text("meta");
        table.timestamps(true, true);
      });
      await db.schema.createTable("user_subscriptions_v2", (table) => {
        table.increments("id");
        table.integer("subscriber_user_id");
        table.integer("subscriber_method_id");
        table.string("event_type");
        table.string("status");
        table.timestamps(true, true);
      });
    }
    await up(db);
    await up(db);
    await db("subscriber_users").insert({ email, status: "ACTIVE" });
    userId = (await db("subscriber_users").where({ email }).first("id")).id;
    await db("subscriber_methods").insert({
      subscriber_user_id: userId,
      method_type: "email",
      method_value: email,
      status: "ACTIVE",
    });
    methodId = (await db("subscriber_methods").where({ subscriber_user_id: userId }).first("id")).id;
    await db("user_subscriptions_v2").insert({
      subscriber_user_id: userId,
      subscriber_method_id: methodId,
      event_type: "incidents",
      status: "ACTIVE",
    });
    repo = new SubscriptionSystemRepository(db);
  });

  afterAll(async () => {
    if (process.env.TEST_DATABASE_URL && userId) {
      await db("user_subscriptions_v2").where({ subscriber_user_id: userId }).del();
      await db("subscriber_methods").where({ subscriber_user_id: userId }).del();
      await db("subscriber_users").where({ id: userId }).del();
    }
    await db.destroy();
  });

  it("defaults existing subscriptions to all monitors and returns saved selections to the sender", async () => {
    const selection = async () =>
      (await repo.getSubscribersForEvent("incidents")).find((entry) => entry.method.id === methodId)?.method
        .monitor_preferences;
    expect(await selection()).toBeNull();
    await repo.updateSubscriberMethod(methodId, { monitor_preferences: '["web"]' });
    expect((await repo.getSubscriberMethodById(methodId))?.monitor_preferences).toBe('["web"]');
    expect(await selection()).toBe('["web"]');
    expect(
      (await repo.getSubscribersByMethodTypeV2("email", 1, 25)).find((entry) => entry.method_id === methodId)
        ?.monitor_preferences,
    ).toBe('["web"]');
    expect((await repo.getSubscriptionsWithMethodsForUser(userId))[0].method.monitor_preferences).toBe('["web"]');
    await repo.updateSubscriberMethod(methodId, { monitor_preferences: "[]" });
    expect(await selection()).toBe("[]");
    await repo.updateSubscriberMethod(methodId, { monitor_preferences: null });
    expect(await selection()).toBeNull();
  });
});
