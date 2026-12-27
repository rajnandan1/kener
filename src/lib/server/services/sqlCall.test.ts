import { beforeEach, describe, expect, it, vi } from "vitest";

const { knex } = vi.hoisted(() => ({
  knex: vi.fn((_config: Record<string, unknown>) => ({ raw: async () => [], destroy: async () => {} })),
}));
vi.mock("knex", () => ({ default: knex }));

import { SQL_DB_TYPE_RULE } from "$lib/anywhere";
import type { SqlMonitor } from "../types/monitor";
import SqlCall from "./sqlCall";

const run = (dbType: unknown, connectionString = "postgresql://u:p@db.example.com:5432/x") =>
  new SqlCall({
    tag: "sql",
    type_data: { dbType, connectionString, query: "SELECT 1", timeout: 1000 },
  } as unknown as SqlMonitor).execute();

beforeEach(() => {
  knex.mockClear();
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

  it.each(["pg", "mysql2"])("runs the query with the %s driver", async (dbType) => {
    expect(await run(dbType)).toMatchObject({ status: "UP" });
    expect(knex).toHaveBeenCalledOnce();
    expect(knex.mock.calls[0][0]).toMatchObject({ client: dbType });
  });
});
