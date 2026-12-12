import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cookies } from "@sveltejs/kit";

const db = vi.hoisted(() => ({ getUserByEmail: vi.fn(), insertUser: vi.fn(async () => [1]) }));
vi.mock("../db/db.js", () => ({ default: db }));
vi.mock("./controller.js", () => ({ GetAllSiteData: vi.fn() }));
vi.mock("../notification/notification_utils.js", () => ({ siteDataToVariables: vi.fn() }));
vi.mock("../notification/email_notification.js", () => ({ default: vi.fn() }));
vi.mock("./generalTemplateController.js", () => ({ GetGeneralEmailTemplateById: vi.fn() }));
vi.mock("./commonController.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./commonController.js")>()),
  HashPassword: vi.fn(async () => "hash"),
  ValidatePassword: vi.fn(() => true),
}));

import { CreateFirstUser, GetLoggedInSession } from "./userController.js";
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
    expect(await GetLoggedInSession(cookies(await GenerateSessionToken(owner)))).toEqual(owner);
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
