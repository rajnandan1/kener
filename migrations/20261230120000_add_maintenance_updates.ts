import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable("maintenance_updates")) return;
  await knex.schema.createTable("maintenance_updates", (table) => {
    table.increments("id").primary();
    table.integer("event_id").unsigned().notNullable().index();
    table.text("message").notNullable();
    table.integer("posted_at").notNullable();
    table.timestamp("created_at").defaultTo(knex.fn.now());
    table.timestamp("updated_at").defaultTo(knex.fn.now());
    table.foreign("event_id").references("id").inTable("maintenances_events").onDelete("CASCADE");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("maintenance_updates");
}
