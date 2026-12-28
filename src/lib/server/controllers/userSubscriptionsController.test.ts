import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  getSubscriberUserByEmail: vi.fn(),
  updateSubscriberUser: vi.fn(),
  getSubscriberMethodByUserAndType: vi.fn(),
  createSubscriberMethod: vi.fn(),
  getSubscriberMethodById: vi.fn(),
  updateSubscriberMethod: vi.fn(),
  getMonitors: vi.fn(),
  getSubscribersForEvent: vi.fn(),
}));
vi.mock("$lib/server/db/db.js", () => ({ default: db }));
vi.mock("./controller.js", () => ({ GetAllSiteData: vi.fn() }));
vi.mock("./generalTemplateController.js", () => ({ GetGeneralEmailTemplateById: vi.fn() }));
vi.mock("../notification/notification_utils.js", () => ({ siteDataToVariables: vi.fn() }));
vi.mock("../notification/email_notification.js", () => ({ default: vi.fn() }));

import {
  GetActiveEmailsForEventType,
  SetSubscriberMonitorPreferences,
  SubscriberLogin,
  VerifySubscriberOTP,
} from "./userSubscriptionsController.js";
import { VerifyToken } from "./commonController.js";
import { GetGeneralEmailTemplateById } from "./generalTemplateController.js";
import sendEmail from "../notification/email_notification.js";

const email = "owner@example.com";
const inOneMinute = () => new Date(Date.now() + 60_000);
const subscriber = (fields: Record<string, unknown>) => ({
  id: 1,
  email,
  status: "ACTIVE",
  verification_code: null,
  verification_expires_at: null,
  ...fields,
});

describe("subscriber monitor preferences", () => {
  it("sends scoped updates only to matching subscribers and all-monitor subscribers", async () => {
    db.getSubscribersForEvent.mockResolvedValue([
      { method: { method_type: "email", method_value: "all@example.com", monitor_preferences: null } },
      { method: { method_type: "email", method_value: "web@example.com", monitor_preferences: '["web"]' } },
      { method: { method_type: "email", method_value: "api@example.com", monitor_preferences: '["api"]' } },
      { method: { method_type: "email", method_value: "none@example.com", monitor_preferences: "[]" } },
    ]);

    expect(await GetActiveEmailsForEventType("incidents", { isGlobal: false, monitorTags: ["web", "other"] })).toEqual([
      "all@example.com",
      "web@example.com",
    ]);
    expect(await GetActiveEmailsForEventType("incidents", { isGlobal: true, monitorTags: [] })).toHaveLength(4);
  });

  it("rejects unavailable monitors and saves a validated selection", async () => {
    db.getSubscriberMethodById.mockResolvedValue({ id: 2 });
    db.getMonitors.mockResolvedValue([{ tag: "web", name: "Web" }]);
    expect(await SetSubscriberMonitorPreferences(2, ["hidden"])).toEqual({
      success: false,
      error: "Monitor selection contains an unavailable monitor",
    });
    expect(db.updateSubscriberMethod).not.toHaveBeenCalled();
    expect(await SetSubscriberMonitorPreferences(2, ["web", "web"])).toEqual({ success: true });
    expect(db.updateSubscriberMethod).toHaveBeenCalledWith(2, { monitor_preferences: '["web"]' });
    await SetSubscriberMonitorPreferences(2, []);
    expect(db.updateSubscriberMethod).toHaveBeenLastCalledWith(2, { monitor_preferences: "[]" });
    await SetSubscriberMonitorPreferences(2, null);
    expect(db.updateSubscriberMethod).toHaveBeenLastCalledWith(2, { monitor_preferences: null });
  });
});

beforeEach(() => {
  vi.stubEnv("KENER_SECRET_KEY", "test-secret");
  db.getSubscriberMethodByUserAndType.mockResolvedValue({ id: 2 });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("SubscriberLogin", () => {
  it("sends the code to the address saved for the subscriber", async () => {
    db.getSubscriberUserByEmail.mockResolvedValue(subscriber({ email: "saved@example.com" }));
    vi.mocked(GetGeneralEmailTemplateById).mockResolvedValue({ template_html_body: "{{email_code}}" } as never);

    expect(await SubscriberLogin(email)).toEqual({ success: true });

    expect(vi.mocked(sendEmail).mock.calls.map((call) => call[3])).toEqual([["saved@example.com"]]);
  });
});

describe("VerifySubscriberOTP", () => {
  it.each([
    ["a null code when no code is pending", null, {}],
    ["a code when no code is pending", "123456", {}],
    ["the pending code when it has no expiry", "123456", { verification_code: "123456" }],
    ["a wrong code", "654321", { verification_code: "123456", verification_expires_at: inOneMinute() }],
  ])("rejects %s", async (_case, code, fields) => {
    db.getSubscriberUserByEmail.mockResolvedValue(subscriber(fields));

    expect(await VerifySubscriberOTP(email, code as string)).toEqual({
      success: false,
      error: "Invalid verification code",
    });
    expect(db.updateSubscriberUser).not.toHaveBeenCalled();
  });

  it("rejects the pending code after it expires", async () => {
    db.getSubscriberUserByEmail.mockResolvedValue(
      subscriber({ verification_code: "123456", verification_expires_at: new Date(Date.now() - 1000) }),
    );

    expect(await VerifySubscriberOTP(email, "123456")).toEqual({ success: false, error: "Verification code expired" });
    expect(db.updateSubscriberUser).not.toHaveBeenCalled();
  });

  it("returns a subscriber token for the pending code and clears the code", async () => {
    db.getSubscriberUserByEmail.mockResolvedValue(
      subscriber({ status: "PENDING", verification_code: "123456", verification_expires_at: inOneMinute() }),
    );

    const result = await VerifySubscriberOTP(email, "123456");

    expect(result.success).toBe(true);
    expect(await VerifyToken(result.token!)).toMatchObject({ email, type: "subscriber" });
    expect(db.updateSubscriberUser).toHaveBeenCalledWith(1, {
      status: "ACTIVE",
      verification_code: null,
      verification_expires_at: null,
    });
  });
});
