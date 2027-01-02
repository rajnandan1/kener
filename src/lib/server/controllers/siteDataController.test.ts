import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({
  db: { getSiteDataByKey: vi.fn(), insertOrUpdateSiteData: vi.fn() },
}));
vi.mock("../db/db.js", () => ({ default: db }));

import { HasRequiredEnv, InsertKeyValue, MaskSiteDataSecret } from "./siteDataController.js";

describe("HasRequiredEnv", () => {
  it("treats an empty KENER_SECRET_KEY as missing", () => {
    vi.stubEnv("ORIGIN", "http://localhost:3000");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("KENER_SECRET_KEY", "");

    expect(HasRequiredEnv()).toBe(false);

    vi.stubEnv("KENER_SECRET_KEY", "a-real-secret");
    expect(HasRequiredEnv()).toBe(true);
    vi.unstubAllEnvs();
  });

  it("accepts HOST_HEADER in place of ORIGIN", () => {
    vi.stubEnv("KENER_SECRET_KEY", "a-real-secret");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("ORIGIN", undefined);
    vi.stubEnv("HOST_HEADER", undefined);

    expect(HasRequiredEnv()).toBe(false);

    // Docker Compose passes an empty string for a variable with no value
    vi.stubEnv("HOST_HEADER", "");
    expect(HasRequiredEnv()).toBe(false);

    vi.stubEnv("HOST_HEADER", "x-forwarded-host");
    expect(HasRequiredEnv()).toBe(true);
    vi.unstubAllEnvs();
  });
});

const captcha = (secret?: string) => ({
  isEnabled: true,
  requirements: { "Site Key": "site-key", ...(secret === undefined ? {} : { "Secret Key": secret }) },
});

describe("MaskSiteDataSecret", () => {
  it("masks the OIDC client secret", () => {
    expect(MaskSiteDataSecret("oidcSettings", { client_id: "id", client_secret: "super-secret" })).toEqual({
      client_id: "id",
      client_secret: "********cret",
    });
  });

  it("masks the captcha secret key and keeps the site key", () => {
    expect(MaskSiteDataSecret("captcha.turnstile", captcha("0x4AAAsecret"))).toEqual(captcha("********cret"));
  });

  it("leaves other keys and empty secrets unchanged", () => {
    expect(MaskSiteDataSecret("siteName", "Kener")).toBe("Kener");
    expect(MaskSiteDataSecret("oidcSettings", { client_secret: "" })).toEqual({ client_secret: "" });
  });
});

describe("InsertKeyValue", () => {
  const stored = (key: string, value: unknown) =>
    db.getSiteDataByKey.mockResolvedValue({ key, value: JSON.stringify(value), data_type: "object" });
  const written = () => JSON.parse(db.insertOrUpdateSiteData.mock.calls[0][1]);

  beforeEach(() => {
    db.getSiteDataByKey.mockReset();
    db.insertOrUpdateSiteData.mockReset();
  });

  it("keeps the stored secret when the masked secret comes back", async () => {
    stored("captcha.hcaptcha", captcha("real-secret"));
    const masked = MaskSiteDataSecret("captcha.hcaptcha", captcha("real-secret"));
    await InsertKeyValue("captcha.hcaptcha", JSON.stringify(masked));
    expect(written()).toEqual(captcha("real-secret"));
  });

  it("keeps the stored secret when a form loaded before a rotation sends the old mask", async () => {
    const oldMask = MaskSiteDataSecret("captcha.hcaptcha", captcha("old-secret"));
    stored("captcha.hcaptcha", captcha("rotated-secret"));
    await InsertKeyValue("captcha.hcaptcha", JSON.stringify(oldMask));
    expect(written()).toEqual(captcha("rotated-secret"));
  });

  it("keeps the stored OIDC secret when the save leaves it out", async () => {
    stored("oidcSettings", { client_id: "id", client_secret: "real-secret" });
    await InsertKeyValue("oidcSettings", JSON.stringify({ client_id: "new-id" }));
    expect(written()).toEqual({ client_id: "new-id", client_secret: "real-secret" });
  });

  it.each([
    ["captcha.turnstile", undefined, captcha("********cret"), captcha("")],
    ["oidcSettings", { client_secret: "" }, { client_secret: "********cret" }, { client_secret: "" }],
  ])("stores an empty %s secret, not the mask, when no secret is stored", async (key, row, sent, saved) => {
    if (row) stored(key, row);
    await InsertKeyValue(key, JSON.stringify(sent));
    expect(written()).toEqual(saved);
  });

  it("saves a new secret, or no secret field, when no secret is stored", async () => {
    await InsertKeyValue("captcha.turnstile", JSON.stringify(captcha("new-secret")));
    await InsertKeyValue("captcha.turnstile", JSON.stringify(captcha()));
    expect(written()).toEqual(captcha("new-secret"));
    expect(JSON.parse(db.insertOrUpdateSiteData.mock.calls[1][1])).toEqual(captcha());
  });

  it("saves a new secret and clears on an empty string", async () => {
    stored("oidcSettings", { client_secret: "real-secret" });
    await InsertKeyValue("oidcSettings", JSON.stringify({ client_secret: "rotated" }));
    await InsertKeyValue("oidcSettings", JSON.stringify({ client_secret: "" }));
    expect(written()).toEqual({ client_secret: "rotated" });
    expect(JSON.parse(db.insertOrUpdateSiteData.mock.calls[1][1])).toEqual({ client_secret: "" });
  });
});

describe("style settings", () => {
  it.each(["", "body { color: #222 }", "a:hover { font-weight: bold }", 'code::after { content: "</stylesheet>"; }'])(
    "accepts CSS %j",
    async (css) => {
      await InsertKeyValue("customCSS", css);
    },
  );
  it.each(["</style>", "body {} </StYle >", "</STYLE/", "</style\t>", "</style"])(
    "rejects style end tags in %j",
    async (css) => {
      await expect(InsertKeyValue("customCSS", css)).rejects.toThrow("Invalid value for key: customCSS");
    },
  );
  it.each([
    { family: "", cssSrc: "" },
    { family: "Source Sans_3-Bold", cssSrc: "https://fonts.googleapis.com/css2?family=Source+Sans+3" },
    { family: "Lato", cssSrc: "https://fonts.bunny.net/css?family=lato:400,700&display=swap" },
  ])("accepts font %j", async (font) => {
    await InsertKeyValue("font", JSON.stringify(font));
  });
  it("rejects a font array", async () => {
    await expect(InsertKeyValue("font", "[]")).rejects.toThrow("Invalid value for key: font");
  });
  it.each([
    null,
    { family: ["Lato"] },
    { family: "Lato'" },
    { family: "Lato\n" },
    { cssSrc: 12 },
    { cssSrc: "http://fonts.bunny.net/css" },
    { cssSrc: "https:fonts.bunny.net/css" },
    { cssSrc: "https:/fonts.googleapis.com/css" },
    { cssSrc: "https://fonts.bunny.net.example.com/css" },
    { cssSrc: "https://user@fonts.googleapis.com/css" },
    { cssSrc: "/fonts.css" },
    { cssSrc: "invalid" },
  ])("rejects invalid font %j", async (font) => {
    await expect(InsertKeyValue("font", JSON.stringify(font))).rejects.toThrow("Invalid value for key: font");
  });
});
