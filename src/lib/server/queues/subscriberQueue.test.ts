import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  getIncidentById: vi.fn(),
  getMonitorsByIncidentId: vi.fn(),
  getMaintenanceById: vi.fn(),
  getMonitorsByMaintenanceId: vi.fn(),
}));
vi.mock("../db/db.js", () => ({ default: db }));
vi.mock("./q.js", () => ({ default: {} }));
vi.mock("./emailQueue.js", () => ({ default: {} }));
vi.mock("../controllers/controller.js", () => ({ GetAllSiteData: vi.fn() }));
vi.mock("../controllers/generalTemplateController.js", () => ({ GetGeneralEmailTemplateById: vi.fn() }));
vi.mock("../controllers/userSubscriptionsController.js", () => ({ GetActiveEmailsForEventType: vi.fn() }));

import { getJobContext } from "./subscriberQueue.js";
import type { SubscriptionVariableMap } from "../notification/types.js";

const variables = (event_type: "incidents" | "maintenances", cta_url: string): SubscriptionVariableMap => ({
  title: "Update",
  cta_url,
  cta_text: "View",
  update_text: "",
  update_subject: "",
  update_id: "1",
  event_type,
});

describe("subscriber queue context", () => {
  beforeEach(() => vi.resetAllMocks());

  it("uses the captured event context", async () => {
    const context = { isGlobal: false, monitorTags: ["web"] };
    expect(await getJobContext({ variables: variables("incidents", ""), context })).toEqual(context);
    expect(db.getIncidentById).not.toHaveBeenCalled();
  });

  it("recovers monitor scope for jobs queued before the upgrade", async () => {
    db.getIncidentById.mockResolvedValue({ is_global: "NO" });
    db.getMonitorsByIncidentId.mockResolvedValue([{ monitor_tag: "api" }]);
    expect(
      await getJobContext({ variables: variables("incidents", "https://example.com/status/incidents/42") }),
    ).toEqual({ isGlobal: false, monitorTags: ["api"] });
    db.getMaintenanceById.mockResolvedValue({ is_global: "YES" });
    db.getMonitorsByMaintenanceId.mockResolvedValue([]);
    expect(await getJobContext({ variables: variables("maintenances", "https://example.com/maintenances/5") })).toEqual(
      {
        isGlobal: true,
        monitorTags: [],
      },
    );
  });

  it("fails explicitly if an old job cannot be matched to its event", async () => {
    await expect(getJobContext({ variables: variables("incidents", "https://example.com/missing") })).rejects.toThrow(
      "Cannot determine monitors",
    );
  });
});
