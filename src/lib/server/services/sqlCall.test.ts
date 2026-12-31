import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { knex } = vi.hoisted(() => ({
  knex: vi.fn((_config: Record<string, unknown>) => ({ raw: async () => [], destroy: async () => {} })),
}));
vi.mock("knex", () => ({ default: knex }));

import { SQL_DB_TYPE_RULE } from "$lib/anywhere";
import type { SqlMonitor } from "../types/monitor";
import SqlCall from "./sqlCall";

const run = (dbType: unknown, connectionString: unknown = "postgresql://u:p@db.example.com:5432/x") =>
  new SqlCall({
    tag: "sql",
    type_data: { dbType, connectionString, query: "SELECT 1", timeout: 1000 },
  } as unknown as SqlMonitor).execute();

beforeEach(() => {
  knex.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SqlCall", () => {
  it.each([
    "better-sqlite3",
    "sqlite3",
    "mssql",
    "oracledb",
    "postgres",
    "mysql",
    "PG",
    "",
    null,
    undefined,
    ["pg"],
    { client: "better-sqlite3" },
  ])("is DOWN for the stored dbType %j and makes no connection", async (dbType) => {
    const result = await run(dbType, "./database/kener.sqlite.db");

    expect(result).toEqual({ status: "DOWN", latency: null, type: "ERROR", error_message: SQL_DB_TYPE_RULE });
    expect(knex).not.toHaveBeenCalled();
  });

  it("keeps the elapsed time of a timeout", async () => {
    // A query that never answers.
    knex.mockImplementationOnce(() => ({ raw: () => new Promise<never[]>(() => {}), destroy: async () => {} }));
    const monitor = { tag: "sql", type_data: { dbType: "pg", connectionString: "x", query: "SELECT 1", timeout: 20 } };
    const result = await new SqlCall(monitor as unknown as SqlMonitor).execute();

    expect(result).toMatchObject({ status: "DOWN", type: "TIMEOUT" });
    expect(result.latency).toBeGreaterThan(0);
  });

  it.each([
    ["$DB_URL", "KENER_VAR_DB_URL"],
    ["$KENER_VAR_DB_URL/app", "KENER_VAR_DB_URL"],
  ])("is DOWN for %s while its variable is not set, and makes no connection", async (connectionString, variable) => {
    const result = await run("pg", connectionString);

    expect(result).toEqual({
      status: "DOWN",
      latency: null,
      type: "ERROR",
      error_message: `The connection string starts with ${connectionString.split("/")[0]}, but the environment variable ${variable} is not set`,
    });
    expect(knex).not.toHaveBeenCalled();
  });

  it("treats an empty variable as not set", async () => {
    vi.stubEnv("KENER_VAR_DB_URL", "");

    expect(await run("pg", "$DB_URL")).toMatchObject({ status: "DOWN", type: "ERROR" });
    expect(knex).not.toHaveBeenCalled();
  });

  it("names the reference and no value when another part of the string is replaced", async () => {
    vi.stubEnv("KENER_VAR_DB", "value-that-must-stay-hidden");

    const { error_message } = await run("pg", "$DB_URL?password=$DB");

    expect(error_message).toContain("KENER_VAR_DB_URL");
    expect(error_message).not.toContain("value-that-must-stay-hidden");
    expect(knex).not.toHaveBeenCalled();
  });

  it("connects with the value of a set reference", async () => {
    vi.stubEnv("KENER_VAR_DB_URL", "postgresql://u:p@db.example.com:5432/x");

    expect(await run("pg", "$DB_URL")).toMatchObject({ status: "UP" });
    expect(knex.mock.calls[0][0]).toMatchObject({ connection: "postgresql://u:p@db.example.com:5432/x" });
  });

  it.each([
    "postgres://u:p@db.example.com/x",
    "host=db.example.com dbname=x",
    "./data/app.db",
    "postgresql://u:$NOT_SET@db.example.com/x",
  ])("passes %s to the driver as it is", async (connectionString) => {
    expect(await run("pg", connectionString)).toMatchObject({ status: "UP" });
    expect(knex.mock.calls[0][0]).toMatchObject({ connection: connectionString });
  });

  it.each(["pg", "mysql2"])("runs the query with the %s driver", async (dbType) => {
    expect(await run(dbType)).toMatchObject({ status: "UP" });
    expect(knex).toHaveBeenCalledOnce();
    expect(knex.mock.calls[0][0]).toMatchObject({ client: dbType });
  });

  it.each([
    ["mysql2", "mysql://u:p@db/x", "mysql://u:p@db/x?allowPublicKeyRetrieval=true"],
    ["mysql2", "mysql://u:p@db/x?charset=utf8mb4", "mysql://u:p@db/x?charset=utf8mb4&allowPublicKeyRetrieval=true"],
    ["mysql2", "mysql://u:p@db/x?allowPublicKeyRetrieval=false", "mysql://u:p@db/x?allowPublicKeyRetrieval=false"],
    ["mysql2", "mysql://u:p@db/x?%61llowPublicKeyRetrieval=false", "mysql://u:p@db/x?%61llowPublicKeyRetrieval=false"],
    ["mysql2", "mysql://u:p%23%40@db/x#label", "mysql://u:p%23%40@db/x?allowPublicKeyRetrieval=true#label"],
    ["mysql2", { host: "db", user: "u" }, { host: "db", user: "u" }],
    ["pg", "postgresql://u:p@db/x", "postgresql://u:p@db/x"],
  ])("connects the %s driver of %s with %s", async (dbType, saved, used) => {
    await run(dbType, saved);
    expect(knex.mock.calls[0][0]).toMatchObject({ connection: used });
  });
});
