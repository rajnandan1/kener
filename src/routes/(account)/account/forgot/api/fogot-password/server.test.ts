import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  getUserByEmail: vi.fn(),
  getUserPasswordHashById: vi.fn(async () => ({ password_hash: "hash" })),
}));
vi.mock("$lib/server/db/db.js", () => ({ default: db }));
vi.mock("$lib/server/controllers/controller.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/server/controllers/controller.js")>()),
  GenerateToken: vi.fn(async () => "reset-token"),
  GetAllSiteData: vi.fn(async () => ({})),
}));
vi.mock("$lib/server/controllers/generalTemplateController", () => ({
  GetGeneralEmailTemplateById: vi.fn(async () => ({ template_html_body: "{{reset_link}}" })),
}));
vi.mock("$lib/server/notification/notification_utils", () => ({ siteDataToVariables: vi.fn(() => ({})) }));
vi.mock("$lib/server/notification/email_notification.js", () => ({ default: vi.fn() }));

import sendEmail from "$lib/server/notification/email_notification.js";
import { POST } from "./+server";

const requestReset = (email: string) =>
  POST({ request: new Request("http://localhost", { method: "POST", body: JSON.stringify({ email }) }) } as never);

beforeEach(() => {
  vi.mocked(sendEmail).mockClear();
});

describe("POST forgot password", () => {
  it("sends the reset link to the address saved on the account", async () => {
    db.getUserByEmail.mockResolvedValue({ id: 1, email: "owner@example.com", is_active: 1, auth_provider: "local" });

    const response = await requestReset("Owner@Example.com");

    expect(response.status).toBe(200);
    expect(vi.mocked(sendEmail).mock.calls.map((call) => call[3])).toEqual([["owner@example.com"]]);
  });

  it("sends nothing when no account matches", async () => {
    db.getUserByEmail.mockResolvedValue(undefined);

    const response = await requestReset("nobody@example.com");

    expect(response.status).toBe(401);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
