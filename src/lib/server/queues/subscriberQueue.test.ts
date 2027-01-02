import { beforeEach, describe, expect, it, vi } from "vitest";

const { worker, templates, emailPush } = vi.hoisted(() => ({
  worker: { run: (async () => {}) as (job: unknown) => Promise<unknown> },
  templates: new Map<string, { template_id: string; template_subject: string; template_html_body: string }>(),
  emailPush: vi.fn(),
}));

vi.mock("./q.js", () => ({
  default: {
    createQueue: () => ({ add: async () => {} }),
    createWorker: (_queue: unknown, processor: (job: unknown) => Promise<unknown>) => {
      worker.run = processor;
      return { on: () => {}, close: async () => {} };
    },
  },
}));
vi.mock("./emailQueue.js", () => ({ default: { push: emailPush } }));
vi.mock("../controllers/controller.js", () => ({
  GetAllSiteData: async () => ({
    siteURL: "https://status.example.com",
    siteName: "Example",
    logo: "",
    colors: { UP: "", DOWN: "", DEGRADED: "", MAINTENANCE: "" },
  }),
}));
vi.mock("../controllers/userSubscriptionsController.js", () => ({
  GetActiveEmailsForEventType: async () => ["reader@example.com"],
}));
vi.mock("../controllers/generalTemplateController.js", () => ({
  GetGeneralEmailTemplateById: vi.fn(async (id: string) => templates.get(id)),
}));

import subscriberQueue, { GetSubscriberEmailTemplate } from "./subscriberQueue.js";
import type { SubscriptionVariableMap } from "../notification/types.js";

const template = (id: string) => ({ template_id: id, template_subject: `${id} subject`, template_html_body: id });

const maintenance: SubscriptionVariableMap = {
  title: "Maintenance Started: DB",
  cta_url: "",
  cta_text: "",
  update_text: "<p>text</p>",
  update_subject: "Maintenance Started: DB",
  update_id: "maintenance_1_ongoing",
  event_type: "maintenances",
  is_maintenance: true,
};

const maintenanceUpdate: SubscriptionVariableMap = {
  title: "Maintenance Update: DB",
  cta_url: "",
  cta_text: "",
  update_text: "We need *ten* more minutes",
  update_subject: "Maintenance Update: DB",
  update_id: "maintenance_1_update_2",
  event_type: "maintenances",
  is_maintenance: true,
  is_maintenance_update: true,
  maintenance_update_text: "We need *ten* more minutes",
};

const incident: SubscriptionVariableMap = {
  title: "Incident: API down",
  cta_url: "",
  cta_text: "",
  update_text: "<p>text</p>",
  update_subject: "Incident: API down",
  update_id: "incident_1",
  event_type: "incidents",
};

beforeEach(() => {
  templates.clear();
  templates.set("subscription_update", template("subscription_update"));
  templates.set("maintenance_update", template("maintenance_update"));
  emailPush.mockClear();
});

describe("GetSubscriberEmailTemplate", () => {
  it("uses maintenance_update for a maintenance mail", async () => {
    expect((await GetSubscriberEmailTemplate(maintenance))?.template_id).toBe("maintenance_update");
  });

  it("keeps subscription_update for an incident mail", async () => {
    expect((await GetSubscriberEmailTemplate(incident))?.template_id).toBe("subscription_update");
  });

  it("falls back to subscription_update when the maintenance_update row is missing", async () => {
    templates.delete("maintenance_update");

    expect((await GetSubscriberEmailTemplate(maintenance))?.template_id).toBe("subscription_update");
  });

  it("uses maintenance_update for a maintenance update mail", async () => {
    expect((await GetSubscriberEmailTemplate(maintenanceUpdate))?.template_id).toBe("maintenance_update");
  });

  it("falls back to subscription_update for a maintenance update mail when the maintenance_update row is missing", async () => {
    templates.delete("maintenance_update");

    expect((await GetSubscriberEmailTemplate(maintenanceUpdate))?.template_id).toBe("subscription_update");
  });
});

describe("subscriber worker", () => {
  it("queues a maintenance mail with the maintenance_update body and subject", async () => {
    await subscriberQueue.push(maintenance);
    await worker.run({ data: { variables: maintenance } });

    expect(emailPush).toHaveBeenCalledTimes(1);
    expect(emailPush.mock.calls[0][0]).toMatchObject({
      toEmails: ["reader@example.com"],
      templateHtmlBody: "maintenance_update",
      templateSubject: "maintenance_update subject",
    });
  });

  it("queues a maintenance update mail with the maintenance_update body and its variables", async () => {
    await subscriberQueue.push(maintenanceUpdate);
    await worker.run({ data: { variables: maintenanceUpdate } });

    expect(emailPush).toHaveBeenCalledTimes(1);
    expect(emailPush.mock.calls[0][0]).toMatchObject({
      templateHtmlBody: "maintenance_update",
      variables: { is_maintenance_update: true, maintenance_update_text: "We need *ten* more minutes" },
    });
  });

  it("queues an incident mail with the subscription_update body", async () => {
    await subscriberQueue.push(incident);
    await worker.run({ data: { variables: incident } });

    expect(emailPush.mock.calls[0][0]).toMatchObject({ templateHtmlBody: "subscription_update" });
  });
});
