import { afterAll, beforeAll, describe, expect, it } from "vitest";
import knex, { type Knex } from "knex";
import { UsersRepository } from "./users";

describe("UsersRepository.getUserByEmail", () => {
  let db: Knex;
  let repo: UsersRepository;

  beforeAll(async () => {
    db = knex({
      client: "better-sqlite3",
      connection: { filename: ":memory:" },
      useNullAsDefault: true,
    });

    await db.schema.createTable("users", (table) => {
      table.increments("id").primary();
      table.string("email", 255).notNullable().unique();
      table.string("name", 255).notNullable();
      table.string("password_hash", 255).notNullable();
      table.integer("is_active").defaultTo(1);
      table.integer("is_verified").defaultTo(0);
      table.string("is_owner").defaultTo("NO");
      table.string("auth_provider", 20).notNullable().defaultTo("local");
      table.string("oidc_sub", 255).nullable().unique();
      table.timestamp("created_at").defaultTo(db.fn.now());
      table.timestamp("updated_at").defaultTo(db.fn.now());
    });
    await db.schema.createTable("roles", (table) => {
      table.string("id").primary();
      table.string("status").notNullable();
    });
    await db.schema.createTable("users_roles", (table) => {
      table.string("roles_id").notNullable();
      table.integer("users_id").notNullable();
    });
    await db("roles").insert({ id: "admin", status: "ACTIVE" });

    repo = new UsersRepository(db);

    // Signup stores emails lowercased. This is the address from issue #815.
    const inserted = await db("users").insert({
      email: "timothy.pace@yours.me.com",
      name: "Timothy Pace",
      password_hash: "hash",
    });
    await db("users_roles").insert({ roles_id: "admin", users_id: inserted[0] });
  });

  afterAll(async () => {
    await db.destroy();
  });

  it("does not match mixed-case input with a case-sensitive exact compare", async () => {
    const row = await db("users").where("email", "Timothy.Pace@yours.me.com").first();
    expect(row).toBeUndefined();
  });

  it("finds a user when the lookup email differs only by case", async () => {
    const user = await repo.getUserByEmail("Timothy.Pace@yours.me.com");
    expect(user).toBeDefined();
    expect(user?.email).toBe("timothy.pace@yours.me.com");
    expect(user?.role_ids).toEqual(["admin"]);
  });

  it("finds a user with an already-normalized email", async () => {
    const user = await repo.getUserByEmail("timothy.pace@yours.me.com");
    expect(user?.email).toBe("timothy.pace@yours.me.com");
  });

  it("trims surrounding whitespace before lookup", async () => {
    const user = await repo.getUserByEmail("  Timothy.Pace@yours.me.com  ");
    expect(user?.email).toBe("timothy.pace@yours.me.com");
  });

  it("returns undefined for a missing address", async () => {
    const user = await repo.getUserByEmail("nobody@example.com");
    expect(user).toBeUndefined();
  });

  it("does not treat email length as a constraint for valid addresses", async () => {
    const longLocal = `${"a".repeat(64)}@example.com`;
    await db("users").insert({
      email: longLocal,
      name: "Long Email",
      password_hash: "hash",
    });
    const user = await repo.getUserByEmail(longLocal.toUpperCase());
    expect(user?.email).toBe(longLocal);
  });
});

describe("UsersRepository.getUserPermissionIdsAllRoles", () => {
  let db: Knex;
  let repo: UsersRepository;

  beforeAll(async () => {
    db = knex({
      client: "better-sqlite3",
      connection: { filename: ":memory:" },
      useNullAsDefault: true,
    });
    await db.schema.createTable("roles", (table) => {
      table.string("id").primary();
      table.string("status").notNullable();
    });
    await db.schema.createTable("users_roles", (table) => {
      table.string("roles_id").notNullable();
      table.integer("users_id").notNullable();
    });
    await db.schema.createTable("roles_permissions", (table) => {
      table.string("roles_id").notNullable();
      table.string("permissions_id").notNullable();
      table.string("status").notNullable();
    });
    await db("roles").insert([
      { id: "on", status: "ACTIVE" },
      { id: "off", status: "INACTIVE" },
      { id: "other", status: "ACTIVE" },
    ]);
    await db("roles_permissions").insert([
      { roles_id: "on", permissions_id: "users.read", status: "ACTIVE" },
      { roles_id: "off", permissions_id: "users.read", status: "ACTIVE" },
      { roles_id: "off", permissions_id: "users.write", status: "ACTIVE" },
      { roles_id: "other", permissions_id: "roles.write", status: "ACTIVE" },
    ]);
    await db("users_roles").insert([
      { users_id: 1, roles_id: "on" },
      { users_id: 1, roles_id: "off" },
      { users_id: 2, roles_id: "other" },
    ]);
    repo = new UsersRepository(db);
  });

  afterAll(async () => {
    await db.destroy();
  });

  it("returns each permission once, inactive roles included", async () => {
    expect((await repo.getUserPermissionIdsAllRoles(1)).sort()).toEqual(["users.read", "users.write"]);
    expect(await repo.getUserPermissionIds(1)).toEqual(["users.read"]);
  });

  it("returns nothing for a user without roles", async () => {
    expect(await repo.getUserPermissionIdsAllRoles(3)).toEqual([]);
  });
});
