import seedSiteData from "../src/lib/server/db/seedSiteData.ts";
import type { Knex } from "knex";

// ORIGIN can carry a base path; links add it again, so only the origin is stored.
function defaultSiteURL(): string {
  const origin = process.env.ORIGIN ?? "";
  return /^https?:\/\//i.test(origin) && URL.canParse(origin) ? new URL(origin).origin : seedSiteData.siteURL;
}

export async function seed(knex: Knex): Promise<void> {
  // Check if the table is empty
  const count = await knex("site_data").count("id as CNT").first();

  const seedDataRecord = { ...seedSiteData, siteURL: defaultSiteURL() } as Record<string, unknown>;
  for (const key in seedDataRecord) {
    if (Object.prototype.hasOwnProperty.call(seedDataRecord, key)) {
      let value = seedDataRecord[key];
      let data_type = typeof value;
      if (data_type === "object") {
        value = JSON.stringify(value);
      }
      const existingEntry = await knex("site_data").where({ key: key }).first();
      if (!existingEntry) {
        await knex("site_data").insert([{ key: key, value: value, data_type: data_type }]);
      }
    }
  }
}
