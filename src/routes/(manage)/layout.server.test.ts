import { describe, expect, it, vi } from "vitest";
import { load } from "./+layout.server";

vi.mock("$lib/server/controllers/controller.js", () => ({
  IsSetupComplete: async () => true,
  GetLoggedInSession: async () => ({ id: 1 }),
  GetAllSiteData: async () => ({ colors: {} }),
  IsEmailSetup: () => false,
}));
vi.mock("$lib/server/controllers/userController.js", () => ({
  GetUserPermissions: async () => new Set(["monitors.read"]),
  RequirePermission: (permissions: Set<string>, permission: string) => {
    if (!permissions.has(permission)) throw new Error("Forbidden");
  },
}));

describe("management layout language", () => {
  it.each([
    ["cs", "pl-PL", "cs"],
    ["unsupported", "en;q=0.2,pl-PL;q=0.9", "pl"],
    [undefined, "cs-CZ", "cs"],
    [undefined, undefined, "en"],
  ] as const)("resolves cookie %s and browser %s for a signed-in user", async (cookie, language, expected) => {
    const get = vi.fn((name: string) => (name === "kener_admin_locale" ? cookie : undefined));
    const result = await load({
      cookies: { get },
      route: { id: "/(manage)/manage/app/monitors" },
      request: new Request("https://example.test/manage/app/monitors", {
        headers: language ? { "accept-language": language } : {},
      }),
    } as unknown as Parameters<typeof load>[0]);

    expect(get).toHaveBeenCalledWith("kener_admin_locale");
    expect(result).toMatchObject({ adminLocale: expected, userPermissions: ["monitors.read"] });
  });
});
