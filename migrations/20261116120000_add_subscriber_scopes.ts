import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasColumn("subscriber_users", "is_site_wide"))) {
    await knex.schema.alterTable("subscriber_users", (table) => {
      table.string("is_site_wide", 3).notNullable().defaultTo("YES");
    });
  }

  if (!(await knex.schema.hasTable("subscriber_page_scopes"))) {
    await knex.schema.createTable("subscriber_page_scopes", (table) => {
      table.integer("subscriber_user_id").unsigned().notNullable();
      table.integer("page_id").unsigned().notNullable();
      table.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
      table.primary(["subscriber_user_id", "page_id"]);
      table.foreign("subscriber_user_id").references("id").inTable("subscriber_users").onDelete("CASCADE");
      table.foreign("page_id").references("id").inTable("pages").onDelete("CASCADE");
      table.index(["page_id"]);
    });
  }

  if (!(await knex.schema.hasTable("subscriber_monitor_scopes"))) {
    await knex.schema.createTable("subscriber_monitor_scopes", (table) => {
      table.integer("subscriber_user_id").unsigned().notNullable();
      table.string("monitor_tag", 255).notNullable();
      table.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
      table.primary(["subscriber_user_id", "monitor_tag"]);
      table.foreign("subscriber_user_id").references("id").inTable("subscriber_users").onDelete("CASCADE");
      table.foreign("monitor_tag").references("tag").inTable("monitors").onDelete("CASCADE");
      table.index(["monitor_tag"]);
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("subscriber_monitor_scopes");
  await knex.schema.dropTableIfExists("subscriber_page_scopes");
  if (await knex.schema.hasColumn("subscriber_users", "is_site_wide")) {
    await knex.schema.alterTable("subscriber_users", (table) => table.dropColumn("is_site_wide"));
  }
}
