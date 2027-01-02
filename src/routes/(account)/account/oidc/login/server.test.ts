import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/controllers/oidcController", () => ({
  GetOidcSettings: async () => ({}),
  BuildAuthorizationUrl: async () => ({
    url: "https://idp.example.com/authorize",
    state: "state",
    nonce: "nonce",
    codeVerifier: "verifier",
  }),
}));

import { GET } from "./+server";

async function cookiesSetBy(address: string) {
  const url = new URL(`${address}/account/oidc/login`);
  const set: Record<string, unknown> = {};
  const event = { url, cookies: { set: (name: string, _value: string, options: unknown) => (set[name] = options) } };

  await expect(GET(event as never)).rejects.toMatchObject({ status: 302 });
  return set;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("OIDC login cookies", () => {
  it.each([
    ["ORIGIN is http", "http://localhost:3000", undefined, "http://localhost:3000", false],
    ["ORIGIN is https", "https://status.example.com", undefined, "https://status.example.com", true],
    // adapter-node reports https: when no PROTOCOL_HEADER is set, also to a browser on plain HTTP
    ["no variable gives the protocol", undefined, undefined, "https://192.168.1.5:3000", false],
    ["the proxy reports https", undefined, "x-forwarded-proto", "https://status.example.com", true],
    ["the proxy reports http", undefined, "x-forwarded-proto", "http://status.example.com", false],
  ])("when %s", async (_case, origin, protocolHeader, address, secure) => {
    vi.stubEnv("ORIGIN", origin);
    vi.stubEnv("PROTOCOL_HEADER", protocolHeader);
    vi.stubEnv("KENER_BASE_PATH", "");

    const options = { path: "/", httpOnly: true, secure, sameSite: "lax", maxAge: 600 };
    expect(await cookiesSetBy(address)).toStrictEqual({
      "oidc-state": options,
      "oidc-nonce": options,
      "oidc-code-verifier": options,
    });
  });
});
