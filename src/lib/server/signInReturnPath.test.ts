import { afterEach, describe, expect, it, vi } from "vitest";
import signInReturnPath from "./signInReturnPath";

const ORIGIN = "https://status.example.com";
const fromValue = (next: string) => signInReturnPath(new URLSearchParams({ next }));
/** What a browser asks for after it reads the Location header. */
const follow = (location: string) => new URL(location, ORIGIN);

afterEach(() => vi.unstubAllEnvs());

const hostile = [
  "https://evil.example",
  "//evil.example",
  "//site.invalid/team", // the host that the function parses against
  "///evil.example",
  "/\\evil.example",
  "\\\\evil.example",
  "/%09/evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  "\t//evil.example",
  "/ /evil.example",
  " //evil.example",
  "/..//evil.example",
  "/.//evil.example",
  "/%2e%2e//evil.example",
  "javascript:alert(1)",
  "evil.example",
  "",
  "/%E0%A4%A",
  "/account/signin",
  "/account/signin?next=%2F",
  "/account/logout",
  "/account/logout/",
  "/account/%6Cogout",
  "/x/../account/logout",
  "/account/",
];

describe.each(["", "/status"])("signInReturnPath with base path '%s'", (base) => {
  const dashboard = `${base}/manage/app/site-configurations`;

  it.each(["/", "/monitors/api", "/team?days=30&tz=Asia%2FKolkata", "/account", "/accounting"])(
    "returns to %s",
    (page) => {
      vi.stubEnv("KENER_BASE_PATH", base);

      expect(fromValue(base + page)).toBe(base + page);
    },
  );

  // With a base path, the same values again below it, so that the prefix check lets them through.
  it.each(base ? [...hostile, ...hostile.map((value) => base + value)] : hostile)("keeps %j on this site", (next) => {
    vi.stubEnv("KENER_BASE_PATH", base);

    const target = follow(fromValue(next));

    expect(target.origin).toBe(ORIGIN);
    expect(target.pathname).not.toMatch(/\/account\//);
  });

  it.each(hostile)("sends %j to the dashboard", (next) => {
    vi.stubEnv("KENER_BASE_PATH", base);

    expect(fromValue(next)).toBe(dashboard);
  });

  it("uses the dashboard when there is no value, two values, or a very long one", () => {
    vi.stubEnv("KENER_BASE_PATH", base);
    const twice = new URLSearchParams([
      ["next", `${base}/a`],
      ["next", `${base}/b`],
    ]);

    expect(signInReturnPath(new URLSearchParams())).toBe(dashboard);
    expect(signInReturnPath(twice)).toBe(dashboard);
    expect(fromValue(`${base}/${"a".repeat(5000)}`)).toBe(dashboard);
  });
});

describe("signInReturnPath below a base path", () => {
  it.each(["/", "/monitors/api", "/statusx", "/status//evil.example", "/status/../admin", "/status/%2e%2e/admin"])(
    "rejects %s",
    (next) => {
      vi.stubEnv("KENER_BASE_PATH", "/status");

      expect(fromValue(next)).toBe("/status/manage/app/site-configurations");
    },
  );

  it("returns to the home page", () => {
    vi.stubEnv("KENER_BASE_PATH", "/status");

    expect(fromValue("/status")).toBe("/status");
  });
});
