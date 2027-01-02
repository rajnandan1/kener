import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";
import { readFileSync } from "node:fs";

const { sendMail } = vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  return { sendMail: vi.fn() };
});
vi.mock("../../notification/smtps.js", () => ({ default: () => ({ sendMail }) }));
vi.mock("../../controllers/emailController.js", () => ({
  IsEmailSetup: () => true,
  IsResendSetup: () => false,
  IsMailKiteSetup: () => false,
}));
vi.mock("../../controllers/commonController.js", () => ({
  GetSMTPFromENV: () => ({ smtp_sender: "kener@example.com" }),
  GetMailKiteFromENV: () => null,
}));
vi.mock("$lib/server/db/db", async () => {
  const { default: DbImpl } = await import("$lib/server/db/dbimpl");
  if (process.env.TEST_DATABASE_URL) {
    const { default: knexOb } = await import("../../../../../knexfile");
    return { default: new DbImpl(knexOb) };
  }
  return {
    default: new DbImpl({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true }),
  };
});

import db from "$lib/server/db/db";
import { seed } from "../../../../../seeds/generate_template";
import maintenanceUpdateTemplate from "./maintenance_update_template";
import subscriptionUpdateTemplate from "./subscription_update_template";
import { maintenanceDetailsToVariables, maintenanceToVariables } from "../../notification/notification_utils";
import type { SiteDataForNotification, SubscriptionVariableMap } from "../../notification/types";
import send from "../../notification/email_notification";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;

const site: SiteDataForNotification = {
  site_url: "https://status.example.com/",
  site_name: "Example",
  site_logo_url: "https://status.example.com/logo.png",
  colors_up: "",
  colors_down: "",
  colors_degraded: "",
  colors_maintenance: "",
};

const event = {
  id: 9,
  maintenance_id: 12,
  title: "Database <upgrade>",
  description: "Read **only** mode",
  start_date_time: 1768478400,
  end_date_time: 1768482000,
} as unknown as Parameters<typeof maintenanceToVariables>[0];

interface Template {
  template_subject: string;
  template_html_body: string;
  template_text_body: string;
}

const statusVariables = (suffix = "ongoing", subjectPrefix = "Maintenance In Progress", now?: number) =>
  maintenanceToVariables(event, "api(DOWN)", "**is now in progress**", suffix, subjectPrefix, site.site_url, { now });

const updateVariables = (): SubscriptionVariableMap => ({
  title: "Maintenance Update: Database <upgrade>",
  update_subject: "Maintenance Update: Database <upgrade>",
  update_text: "We need *ten* more minutes",
  update_id: "maintenance_9_update_3",
  cta_url: `${site.site_url}maintenances/9`,
  cta_text: "View Maintenance Details",
  event_type: "maintenances",
  is_maintenance: true,
  ...maintenanceDetailsToVariables(event, "api(DOWN)"),
  is_maintenance_update: true,
  maintenance_update_text: "We need *ten* more minutes",
});

const sendWith = async (template: Template, variables: SubscriptionVariableMap) => {
  sendMail.mockReset();
  await send(
    template.template_html_body,
    template.template_subject,
    { ...site, ...variables } as unknown as Record<string, string | number | boolean>,
    ["reader@example.com"],
    undefined,
    template.template_text_body,
  );
  const { subject, html, text } = sendMail.mock.calls[0][0] as { subject: string; html: string; text: string };
  return { subject, html, text };
};

const render = (template: Template) => sendWith(template, statusVariables());

const emailTemplatesDoc = readFileSync(
  new URL("../../../../routes/(docs)/docs/content/v4/guides/email-templates.md", import.meta.url),
  "utf8",
);
const frenchSubject =
  emailTemplatesDoc.match(/Example in French[^\n]*\*\*Subject\*\*:\n\n```text\n([^\n]+)\n```/)?.[1] ?? "";
const frenchHtmlBody = emailTemplatesDoc.match(/\*\*HTML Body\*\*:\n\n```html\n([\s\S]+?)\n```/)?.[1] ?? "";
const frenchTextBody = emailTemplatesDoc.match(/\*\*Text Body\*\*:\n\n```text\n([\s\S]+?)\n```/)?.[1] ?? "";
const frenchEventLines: Record<string, string> = {
  created: "Une maintenance est planifiée : Database <upgrade>.",
  starting_soon: "La maintenance Database <upgrade> commence dans 60 minutes.",
  ongoing: "La maintenance Database <upgrade> a commencé.",
  completed: "La maintenance Database <upgrade> est terminée.",
  cancelled: "La maintenance Database <upgrade> est annulée.",
  update: "Nouvelles de la maintenance Database <upgrade> :",
};

beforeEach(() => {
  sendMail.mockReset();
});

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (name: string) => name.slice("/migrations/".length),
      getMigration: async (name: string) => migrations[name],
    },
  });
  await knex("general_email_templates").del();
});

afterAll(async () => {
  await knex.destroy();
});

describe("generate_template seed", () => {
  it("inserts maintenance_update once when it runs twice", async () => {
    await seed(knex);
    await seed(knex);

    const rows = await knex("general_email_templates").where({ template_id: "maintenance_update" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      template_subject: maintenanceUpdateTemplate.template_subject,
      template_html_body: maintenanceUpdateTemplate.template_html_body,
      template_text_body: maintenanceUpdateTemplate.template_text_body,
    });
    expect((await knex("general_email_templates").select("template_id")).map((r) => r.template_id).sort()).toEqual([
      "forgot_password",
      "invite_user",
      "maintenance_update",
      "subscription_account_code",
      "subscription_update",
      "verify_email",
    ]);
  });

  it("keeps an edited maintenance_update when it runs again", async () => {
    await seed(knex);
    await knex("general_email_templates")
      .where({ template_id: "maintenance_update" })
      .update({ template_subject: "Maintenance : {{maintenance_title}}" });

    await seed(knex);

    const row = await knex("general_email_templates").where({ template_id: "maintenance_update" }).first();
    expect(row.template_subject).toBe("Maintenance : {{maintenance_title}}");
    await knex("general_email_templates")
      .where({ template_id: "maintenance_update" })
      .update({ template_subject: maintenanceUpdateTemplate.template_subject });
  });
});

describe("generate_template seed on an instance that edited subscription_update", () => {
  const editedSubscription = {
    template_subject: "Nouvelles : {{update_subject}}",
    template_html_body: "<p>Bonjour,</p>{{{update_text}}}<p>L'équipe {{site_name}}</p>",
    template_text_body: "Bonjour, {{update_text}}",
  };

  beforeEach(async () => {
    await knex("general_email_templates").del();
  });

  afterAll(async () => {
    await knex("general_email_templates").del();
    await seed(knex);
  });

  it("creates maintenance_update as a copy of the edited subscription_update", async () => {
    await knex("general_email_templates").insert({ template_id: "subscription_update", ...editedSubscription });

    await seed(knex);

    const row = await knex("general_email_templates").where({ template_id: "maintenance_update" }).first();
    expect(row).toMatchObject(editedSubscription);
    const subscriptionRow = await knex("general_email_templates").where({ template_id: "subscription_update" }).first();
    expect(subscriptionRow).toMatchObject(editedSubscription);
    expect(await render(row)).toEqual(await render(subscriptionRow));
  });

  it("creates maintenance_update with the default content when no subscription_update row exists", async () => {
    await seed(knex);

    const row = await knex("general_email_templates").where({ template_id: "maintenance_update" }).first();
    expect(row).toMatchObject({
      template_subject: maintenanceUpdateTemplate.template_subject,
      template_html_body: maintenanceUpdateTemplate.template_html_body,
      template_text_body: maintenanceUpdateTemplate.template_text_body,
    });
  });

  it("keeps an edited maintenance_update when it runs twice", async () => {
    await knex("general_email_templates").insert({ template_id: "subscription_update", ...editedSubscription });
    await seed(knex);
    const editedMaintenance = {
      template_subject: "Maintenance : {{maintenance_title}}",
      template_html_body: "<p>{{maintenance_title}}</p>",
      template_text_body: "{{maintenance_title}}",
    };
    await knex("general_email_templates").where({ template_id: "maintenance_update" }).update(editedMaintenance);
    await knex("general_email_templates")
      .where({ template_id: "subscription_update" })
      .update({ template_subject: "Autre objet" });

    await seed(knex);
    await seed(knex);

    const rows = await knex("general_email_templates").where({ template_id: "maintenance_update" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject(editedMaintenance);
  });
});

describe("default maintenance_update template", () => {
  it("renders the same mail as subscription_update for a maintenance", async () => {
    await seed(knex);
    const maintenanceRow = await knex("general_email_templates").where({ template_id: "maintenance_update" }).first();
    const subscriptionRow = await knex("general_email_templates").where({ template_id: "subscription_update" }).first();

    const before = await render(subscriptionRow);
    const after = await render(maintenanceRow);

    expect(after).toEqual(before);
    expect(await render(maintenanceUpdateTemplate)).toEqual(await render(subscriptionUpdateTemplate));
    expect(after.subject).toBe("Maintenance In Progress: Database <upgrade>");
    expect(after.html).toContain("Jan 15, 2026, 12:00:00 PM UTC");
  });

  it("renders the same update mail as subscription_update", async () => {
    const before = await sendWith(subscriptionUpdateTemplate, updateVariables());
    const after = await sendWith(maintenanceUpdateTemplate, updateVariables());

    expect(after).toEqual(before);
    expect(after.subject).toBe("Maintenance Update: Database <upgrade>");
    expect(after.html).toContain("<em>ten</em>");
    expect(after.text).toBe("We need *ten* more minutes");
  });

  it("renders event sections in the subject", async () => {
    const subject =
      "{{#is_maintenance_reminder}}Rappel : {{maintenance_title}} dans {{maintenance_starts_in_minutes}} min{{/is_maintenance_reminder}}" +
      "{{#is_maintenance_started}}En cours : {{maintenance_title}}{{/is_maintenance_started}}";
    const template = { template_subject: subject, template_html_body: "", template_text_body: "" };

    const mail = await sendWith(template, statusVariables("starting_soon", "Soon", event.start_date_time - 1800));

    expect(mail.subject).toBe("Rappel : Database <upgrade> dans 30 min");
  });

  it("keeps the documented French subject under the 255 characters of its column for all six events", async () => {
    expect(frenchSubject).toContain("{{maintenance_title}}");
    expect(frenchSubject.length).toBeLessThan(255);
    const template = { template_subject: frenchSubject, template_html_body: "", template_text_body: "" };
    const subjects = [];
    for (const suffix of ["created", "starting_soon", "ongoing", "completed", "cancelled"]) {
      subjects.push((await sendWith(template, statusVariables(suffix, "Maintenance"))).subject);
    }
    subjects.push((await sendWith(template, updateVariables())).subject);

    expect(subjects).toEqual([
      "Maintenance Database <upgrade>",
      "Rappel : Maintenance Database <upgrade>",
      "Maintenance Database <upgrade>",
      "Maintenance Database <upgrade>",
      "Annulée : Maintenance Database <upgrade>",
      "Mise à jour : Maintenance Database <upgrade>",
    ]);
  });

  it.each([
    ["created", "Maintenance Database <upgrade>"],
    ["starting_soon", "Rappel : Maintenance Database <upgrade>"],
    ["ongoing", "Maintenance Database <upgrade>"],
    ["completed", "Maintenance Database <upgrade>"],
    ["cancelled", "Annulée : Maintenance Database <upgrade>"],
  ])("renders the documented French subject for %s", async (suffix, expected) => {
    const template = { template_subject: frenchSubject, template_html_body: "", template_text_body: "" };

    const mail = await sendWith(template, statusVariables(suffix, "Maintenance", event.start_date_time - 3600));

    expect(mail.subject).toBe(expected);
  });

  it.each(Object.keys(frenchEventLines))(
    "names the event in the documented French text body, and in the text of the HTML body, for %s",
    async (suffix) => {
      expect(frenchHtmlBody).not.toBe("");
      expect(frenchTextBody).not.toBe("");
      const variables =
        suffix === "update" ? updateVariables() : statusVariables(suffix, "Maintenance", event.start_date_time - 3600);

      for (const template_text_body of [frenchTextBody, ""]) {
        const mail = await sendWith(
          { template_subject: frenchSubject, template_html_body: frenchHtmlBody, template_text_body },
          variables,
        );
        const lines = mail.text.split("\n");

        expect(lines.filter((line) => Object.values(frenchEventLines).includes(line))).toEqual([
          frenchEventLines[suffix],
        ]);
        expect(mail.text.includes("more minutes")).toBe(suffix === "update");
        expect(mail.text.replaceAll("**", "")).toContain("Read only mode");
        expect(mail.text).toContain("Jan 15, 2026, 12:00:00 PM UTC");
        expect(mail.text).toContain("Jan 15, 2026, 1:00:00 PM UTC");
      }
    },
  );

  it("renders the documented French subject and body for an update", async () => {
    const template = {
      template_subject: frenchSubject,
      template_html_body:
        "{{#is_maintenance_started}}<p>started</p>{{/is_maintenance_started}}" +
        "{{#is_maintenance_update}}<p>Nouvelles de la maintenance <strong>{{maintenance_title}}</strong> :</p>" +
        "{{{maintenance_update_text}}}{{/is_maintenance_update}}{{{maintenance_description}}}",
      template_text_body: "{{maintenance_update_text}}",
    };

    const mail = await sendWith(template, updateVariables());

    expect(mail.subject).toBe("Mise à jour : Maintenance Database <upgrade>");
    expect(mail.html).toContain("<strong>Database &lt;upgrade&gt;</strong>");
    expect(mail.html).toContain("<em>ten</em>");
    expect(mail.html).toContain("<strong>only</strong>");
    expect(mail.html).not.toContain("started");
    expect(mail.text).toBe("We need *ten* more minutes");
  });
});
