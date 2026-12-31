import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasColumn("subscriber_methods", "monitor_preferences"))) {
    await knex.schema.alterTable("subscriber_methods", (table) => {
      table.text("monitor_preferences").nullable();
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasColumn("subscriber_methods", "monitor_preferences")) {
    await knex.schema.alterTable("subscriber_methods", (table) => {
      table.dropColumn("monitor_preferences");
    });
  }
}
