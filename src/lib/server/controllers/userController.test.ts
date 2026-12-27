import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cookies } from "@sveltejs/kit";

const db = vi.hoisted(() => ({
  getUserByEmail: vi.fn(),
  getUserPasswordHashById: vi.fn(async () => ({ password_hash: "stored-hash", session_version: 0 })),
  insertUser: vi.fn(async () => [1]),
  getRoleById: vi.fn(),
  getRolePermissions: vi.fn(async () => []),
}));
vi.mock("../db/db.js", () => ({ default: db }));
vi.mock("./controller.js", () => ({ GetAllSiteData: vi.fn(async () => ({})) }));
vi.mock("../notification/notification_utils.js", () => ({ siteDataToVariables: vi.fn(() => ({})) }));
vi.mock("../notification/email_notification.js", () => ({ default: vi.fn() }));
vi.mock("./generalTemplateController.js", () => ({ GetGeneralEmailTemplateById: vi.fn() }));
vi.mock("./commonController.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./commonController.js")>()),
  HashPassword: vi.fn(async () => "hash"),
  ValidatePassword: vi.fn(() => true),
}));

import { CreateFirstUser, GetLoggedInSession, SendInvitationEmail } from "./userController.js";
import sendEmail from "../notification/email_notification.js";
import { GetGeneralEmailTemplateById } from "./generalTemplateController.js";
import { GenerateSessionToken, GenerateToken, GenerateTokenWithExpiry } from "./commonController.js";

const email = "owner@example.com";
const owner = { id: 1, email, name: "Owner", is_active: 1, is_owner: "YES" };
const cookies = (token: string) => ({ get: (name: string) => (name === "kener-user" ? token : undefined) }) as Cookies;

describe("GetLoggedInSession", () => {
  beforeEach(() => {
    vi.stubEnv("KENER_SECRET_KEY", "test-secret");
    db.getUserByEmail.mockResolvedValue(owner);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    db.getUserByEmail.mockReset();
  });

  it("accepts a token from sign-in", async () => {
    expect(await GetLoggedInSession(cookies(await GenerateSessionToken(owner, "stored-hash", 0)))).toEqual(owner);
  });

  it.each([
    [
      "a subscriber token",
      () =>
        GenerateTokenWithExpiry({ subscriber_user_id: 1, subscriber_method_id: 1, email, type: "subscriber" }, "1y"),
    ],
    ["a password reset token", () => GenerateToken({ email, generatedAt: Date.now() })],
    ["an invitation token", () => GenerateToken({ email, validTill: Date.now() + 60_000 })],
    ["a token without a type", () => GenerateToken(owner)],
    ["a session token from before the password change", () => GenerateSessionToken(owner, "older-hash", 0)],
    ["a session token without a password tag", () => GenerateToken({ ...owner, type: "session" })],
  ])("rejects %s for the same email", async (_case, mint) => {
    expect(await GetLoggedInSession(cookies(await mint()))).toBeNull();
  });
});

const create = (address: string) => CreateFirstUser({ email: address, name: "Admin User", password: "Passw0rd!" });

describe("validateEmailOrThrow (via CreateFirstUser)", () => {
  it("accepts a normal email", async () => {
    await expect(create("user@example.com")).resolves.toEqual([1]);
  });

  it("does not reject an address of exactly 254 characters on length", async () => {
    const address = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(61)}`;
    expect(address).toHaveLength(254);
    await expect(create(address)).resolves.toEqual([1]);
  });

  it("rejects an address longer than 254 characters", async () => {
    const address = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(62)}`;
    expect(address).toHaveLength(255);
    await expect(create(address)).rejects.toThrow(/valid email/);
  });

  it("rejects a 50k-dot email quickly instead of running the quadratic regex", async () => {
    const address = "a@" + ".".repeat(50_000) + "@";
    const start = performance.now();
    await expect(create(address)).rejects.toThrow(/valid email/);
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe("SendInvitationEmail", () => {
  const caller = { id: 1, permissions: new Set<string>() };

  beforeEach(() => {
    vi.stubEnv("KENER_SECRET_KEY", "test-secret");
    db.getUserByEmail.mockResolvedValue(undefined);
    db.getRoleById.mockResolvedValue({ id: "member", status: "ACTIVE" });
    vi.mocked(GetGeneralEmailTemplateById).mockResolvedValue({
      template_html_body: "<p>{{invitation_link}}</p>",
      template_subject: "Invitation",
      template_text_body: "{{invitation_link}}",
    } as Awaited<ReturnType<typeof GetGeneralEmailTemplateById>>);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    db.getUserByEmail.mockReset();
    db.insertUser.mockClear();
    db.getRoleById.mockReset();
    vi.mocked(sendEmail).mockReset();
    vi.mocked(GetGeneralEmailTemplateById).mockReset();
  });

  it("keeps the user and points to Resend Invitation when the email cannot be sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(sendEmail).mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:1"));

    const invite = SendInvitationEmail(caller, "new@example.com", ["member"], "New User");

    await expect(invite).rejects.toThrow("User created, but the invitation email was not sent");
    await expect(invite).rejects.toThrow("Resend Invitation");
    expect(db.insertUser).toHaveBeenCalledWith(expect.objectContaining({ email: "new@example.com" }));
  });

  it("resolves when the email is sent", async () => {
    vi.mocked(sendEmail).mockResolvedValue({} as Awaited<ReturnType<typeof sendEmail>>);

    await expect(SendInvitationEmail(caller, "new@example.com", ["member"], "New User")).resolves.toBeUndefined();
    expect(sendEmail).toHaveBeenCalledOnce();
  });
});
