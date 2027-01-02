import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasColumn("users", "session_version"))) {
    await knex.schema.alterTable("users", (table) => {
      table.integer("session_version").notNullable().defaultTo(0);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasColumn("users", "session_version")) {
    // Not table.dropColumn: on SQLite knex then replaces the table, and dropping the old one deletes the users_roles rows.
    await knex.raw("ALTER TABLE users DROP COLUMN session_version");
  }
}
