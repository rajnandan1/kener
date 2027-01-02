import knex from "knex";
import knexOb from "../knexfile.js";
import { migrateToLatest } from "../src/lib/server/db/migrate.ts";

const db = knex(knexOb);

try {
  await migrateToLatest(db);
} catch (err) {
  console.error("Error running migrations:", err);
  process.exitCode = 1;
} finally {
  await db.destroy();
}
