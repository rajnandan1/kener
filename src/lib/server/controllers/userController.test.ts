import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cookies } from "@sveltejs/kit";

const db = vi.hoisted(() => ({ getUserByEmail: vi.fn() }));
vi.mock("../db/db.js", () => ({ default: db }));
vi.mock("./controller.js", () => ({ GetAllSiteData: vi.fn() }));

import { GetLoggedInSession } from "./userController.js";
import { GenerateSessionToken, GenerateToken, GenerateTokenWithExpiry } from "./commonController.js";

const email = "owner@example.com";
const owner = { id: 1, email, name: "Owner", is_active: 1, is_owner: "YES" };
const cookies = (token: string) => ({ get: (name: string) => (name === "kener-user" ? token : undefined) }) as Cookies;

beforeEach(() => {
  vi.stubEnv("KENER_SECRET_KEY", "test-secret");
  db.getUserByEmail.mockResolvedValue(owner);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("GetLoggedInSession", () => {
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
