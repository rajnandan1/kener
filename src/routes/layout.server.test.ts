import { afterEach, describe, expect, it, vi } from "vitest";
import { load } from "./+layout.server";

const paths = vi.hoisted(() => ({ base: "" }));
vi.mock("$app/paths", () => paths);

async function localeFor(path: string, routeId: string | null, cookie?: string, language = "cs-CZ") {
  const url = new URL(path, "https://example.test");
  const get = vi.fn((name: string) => (name === "kener_admin_locale" ? cookie : undefined));
  const result = await load({
    route: { id: routeId },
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

  it.each([
    ["/%61ccount/signin", "/(account)/account/signin"],
    ["/%6Danage/app/users", "/(manage)/manage/app/users"],
  ])("uses the matched panel route even when the path is encoded: %s", async (path, routeId) => {
    const { result, get } = await localeFor(path, routeId, "pl");
    expect(result).toMatchObject({
      adminLocale: "pl",
      adminErrors: { lang: "pl-PL", text: { Forbidden: "Brak dostępu" } },
    });
    expect(get).toHaveBeenCalledWith("kener_admin_locale");
  });

  it.each(["/account", "/manage"])(
    "keeps a matched public page at %s independent of panel preferences",
    async (path) => {
      const { result, get } = await localeFor(path, "/(kener)/[page_path]", "pl");
      expect(result).toMatchObject({ adminLocale: null, adminErrors: null });
      expect(get).not.toHaveBeenCalled();
    },
  );

  it.each(["/manage", "/manage/", "/manage/app/missing", "/account", "/account/missing"])(
    "falls back to the panel path for unmatched requests to %s",
    async (path) => {
      const { result, get } = await localeFor(path, null, "pl");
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
      const { result, get } = await localeFor(path, null, "pl");
      expect(result).toMatchObject({ adminLocale: null, adminErrors: null });
      expect(get).not.toHaveBeenCalled();
    },
  );

  it("honors the configured base path and falls back to browser languages", async () => {
    paths.base = "/status";
    expect((await localeFor("/status/%61ccount/signin", "/(account)/account/signin")).result).toMatchObject({
      adminLocale: "cs",
      adminErrors: { lang: "cs-CZ", text: { Forbidden: "Přístup odepřen" } },
    });
    expect((await localeFor("/status/manage/missing", null, "xx")).result).toMatchObject({ adminLocale: "cs" });
    expect((await localeFor("/status/account/missing", null, undefined, "qaa")).result).toMatchObject({
      adminLocale: "en",
    });
    expect((await localeFor("/public/manage", null, "pl")).result).toMatchObject({
      adminLocale: null,
      adminErrors: null,
    });
    expect((await localeFor("/status/management", null, "pl")).result).toMatchObject({
      adminLocale: null,
      adminErrors: null,
    });
  });
});
