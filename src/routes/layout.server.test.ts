import { afterEach, describe, expect, it, vi } from "vitest";
import { load } from "./+layout.server";

const paths = vi.hoisted(() => ({ base: "" }));
vi.mock("$app/paths", () => paths);

async function localeFor(path: string, cookie?: string, language = "cs-CZ") {
  const url = new URL(path, "https://example.test");
  const get = vi.fn((name: string) => (name === "kener_admin_locale" ? cookie : undefined));
  const result = await load({
    cookies: { get },
    request: new Request(url, { headers: { "accept-language": language } }),
    url,
  } as unknown as Parameters<typeof load>[0]);
  return { result, get };
}

describe("root error boundary language", () => {
  afterEach(() => {
    paths.base = "";
  });

  it.each(["/manage", "/manage/", "/manage/app/monitors", "/account", "/account/signin"])(
    "uses the panel preference on %s",
    async (path) => {
      const { result, get } = await localeFor(path, "pl");
      expect(result).toMatchObject({
        adminLocale: "pl",
        adminErrors: { lang: "pl-PL", text: { Forbidden: "Brak dostępu" } },
      });
      expect(get).toHaveBeenCalledWith("kener_admin_locale");
    },
  );

  it.each(["/", "/management", "/accounting", "/manage-other", "/foo/manage", "/?next=/account"])(
    "does not read the preference on %s",
    async (path) => {
      const { result, get } = await localeFor(path, "pl");
      expect(result).toMatchObject({ adminLocale: null, adminErrors: null });
      expect(get).not.toHaveBeenCalled();
    },
  );

  it("honors the configured base path and falls back to browser languages", async () => {
    paths.base = "/status";
    expect((await localeFor("/status/manage/app", "xx")).result).toMatchObject({ adminLocale: "cs" });
    expect((await localeFor("/status/account", undefined, "fr")).result).toMatchObject({ adminLocale: "en" });
    expect((await localeFor("/public/manage", "pl")).result).toMatchObject({ adminLocale: null, adminErrors: null });
    expect((await localeFor("/status/management", "pl")).result).toMatchObject({
      adminLocale: null,
      adminErrors: null,
    });
  });
});
