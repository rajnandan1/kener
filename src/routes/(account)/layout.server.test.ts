import { describe, expect, it, vi } from "vitest";
import { load } from "./+layout.server";

vi.mock("$lib/server/controllers/layoutController", () => ({
  GetLayoutServerData: async () => ({ locale: "fr" }),
}));

describe("account layout language", () => {
  it.each([
    ["pl", "cs-CZ", "pl"],
    ["unsupported", "en;q=0.2,cs-CZ;q=0.9", "cs"],
    [undefined, "pl-PL", "pl"],
    [undefined, undefined, "en"],
  ] as const)(
    "resolves cookie %s and browser %s independently of the public locale",
    async (cookie, language, expected) => {
      const get = vi.fn((name: string) => (name === "kener_admin_locale" ? cookie : undefined));
      const result = await load({
        cookies: { get },
        request: new Request("https://example.test/account/signin", {
          headers: language ? { "accept-language": language } : {},
        }),
      } as unknown as Parameters<typeof load>[0]);

      expect(get).toHaveBeenCalledWith("kener_admin_locale");
      expect(result).toMatchObject({ adminLocale: expected, locale: "fr" });
    },
  );
});
