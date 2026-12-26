import type { Knex } from "knex";

/**
 * Runs migrations on SQLite with foreign keys off, and turns them on again afterwards.
 *
 * SQLite cannot change a column in place. A migration, or knex itself for `.alter()` and `dropColumn()`, makes a new
 * table, copies the rows, drops the old table, and renames the new one. With foreign keys on, `DROP TABLE` deletes the
 * rows first, and ON DELETE CASCADE then deletes the rows that point to them (#1023). SQLite ignores
 * `PRAGMA foreign_keys` inside a transaction, so a migration cannot turn them off itself.
 */
export async function withForeignKeysOff<T>(db: Knex, run: () => Promise<T>): Promise<T> {
  if (db.client.config.client !== "better-sqlite3") return await run();
  // The pragma belongs to the connection. The SQLite pool of knex has only one, so `run` uses the same one.
  await db.raw("PRAGMA foreign_keys = OFF");
  try {
    return await run();
  } finally {
    await db.raw("PRAGMA foreign_keys = ON");
  }
}

/** Runs all pending migrations. The app and `npm run migrate` both start them here. */
export async function migrateToLatest(db: Knex): Promise<void> {
  // Rename old .js migration entries to .ts in the knex_migrations table
  // so Knex can find the renamed files on disk
  if (await db.schema.hasTable("knex_migrations")) {
    const oldJsMigrations = await db("knex_migrations").where("name", "like", "%.js");
    for (const row of oldJsMigrations) {
      const newName = row.name.replace(/\.js$/, ".ts");
      await db("knex_migrations").where("id", row.id).update({ name: newName });
      console.log(`Renamed migration record: ${row.name} -> ${newName}`);
    }
  }

  const [batch, names] = await withForeignKeysOff(db, () => db.migrate.latest());
  console.log(names.length > 0 ? `Batch ${batch} run: ${names.length} migrations` : "Already up to date");
}
