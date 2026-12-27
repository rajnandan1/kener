import createKnex, { type Knex } from "knex";
import { readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrateToLatest, withForeignKeysOff } from "./migrate";

// The foreign keys of the other engines do not delete rows when a table is changed, so this file always uses SQLite.

type Row = Record<string, unknown>;

// Changes of existing values that a migration makes on purpose: "<migration> <table>.<column>"
const INTENDED = ["20260325120000_multi_monitor_alerts.ts monitor_alerts_config.monitor_tag"];

const files = readdirSync("migrations").sort();
let db: Knex;

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  db = createKnex({
    client: "better-sqlite3",
    connection: { filename: ":memory:" },
    useNullAsDefault: true,
    migrations: { directory: "./migrations" },
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await db.destroy();
});

const tableNames = async (): Promise<string[]> =>
  (await db("sqlite_master").where({ type: "table" }).pluck("name")).filter((name) => !/^(sqlite|knex)_/.test(name));

const readAll = async (): Promise<Record<string, Row[]>> =>
  Object.fromEntries(
    await Promise.all((await tableNames()).map(async (t) => [t, await db(t).select("*").orderBy("rowid")])),
  );

/** Puts a row in each empty table and a value in each empty column, so that every foreign key points to a row. */
async function fill() {
  const waiting = new Set(await tableNames());
  while (waiting.size > 0) {
    const before = waiting.size;
    for (const table of waiting) {
      const foreignKeys: { from: string; to: string; table: string }[] = await db.raw(
        `PRAGMA foreign_key_list(${table})`,
      );
      if (foreignKeys.some((fk) => fk.table !== table && waiting.has(fk.table))) continue;
      const row: Row = {};
      for (const { name, type } of await db.raw(`PRAGMA table_info(${table})`)) {
        const fk = foreignKeys.find((key) => key.from === name);
        if (fk) row[name] = (await db(fk.table).first())[fk.to];
        else row[name] = /int|float|real|bool/i.test(type) ? 1 : `${name} value`;
      }
      if (!(await db(table).first())) await db(table).insert(row);
      for (const [name, value] of Object.entries(row))
        await db(table)
          .whereNull(name)
          .update({ [name]: value });
      waiting.delete(table);
    }
    if (waiting.size === before) throw new Error(`No row possible for ${[...waiting].join(", ")}`);
  }
}

/** Each row of `before` must still exist with the same values in the columns that still exist. */
async function expectRowsKept(before: Record<string, Row[]>, migrations: string[]) {
  const after = await readAll();
  const lost: string[] = [];
  for (const [table, rows] of Object.entries(before)) {
    const columns = Object.keys(await db(table).columnInfo()).filter(
      (column) => column in rows[0] && !migrations.some((file) => INTENDED.includes(`${file} ${table}.${column}`)),
    );
    const pick = (row: Row) => JSON.stringify(columns.map((column) => row[column]));
    const kept = new Set((after[table] ?? []).map(pick));
    for (const row of rows.map(pick)) if (!kept.has(row)) lost.push(`${table} ${row}`);
  }
  expect(lost, `rows lost in ${migrations}`).toEqual([]);
  expect(await db.raw("PRAGMA foreign_key_check"), `dangling rows after ${migrations}`).toEqual([]);
}

const foreignKeys = async () => (await db.raw("PRAGMA foreign_keys"))[0].foreign_keys;

describe("migrations on SQLite", () => {
  it("keep each row of each table, one migration at a time", async () => {
    for (const file of files) {
      const before = await readAll();
      await withForeignKeysOff(db, () => db.migrate.up());
      await expectRowsKept(before, [file]);
      await fill();
    }
  });

  it("keep each row in one update from v4.0.13", async () => {
    const first = files.findIndex((file) => file.startsWith("20260310120000"));
    for (let i = 0; i < first; i++) await db.migrate.up();
    await fill();
    const before = await readAll();

    await migrateToLatest(db);

    await expectRowsKept(before, files.slice(first));
    expect(await db("monitor_alerts_config_monitors").select("monitor_alerts_id", "monitor_tag")).toEqual([
      { monitor_alerts_id: 1, monitor_tag: before.monitors[0].tag },
    ]);
    expect(await foreignKeys()).toBe(1);
  });

  // A rollback runs with foreign keys on
  it("keep each linked row when session_version is removed and added again", async () => {
    await migrateToLatest(db);
    await fill();
    const before = await readAll();
    const name = "20261227120000_add_user_session_version.ts";

    await db.migrate.down({ name });
    expect(await db.schema.hasColumn("users", "session_version")).toBe(false);
    await expectRowsKept(before, [name]);
    await db.migrate.up({ name });

    expect(await db("users").pluck("session_version")).toEqual([0]);
  });

  it("turn foreign keys on again after an error", async () => {
    await expect(withForeignKeysOff(db, () => db.raw("not sql"))).rejects.toThrow();
    expect(await foreignKeys()).toBe(1);
  });
});
