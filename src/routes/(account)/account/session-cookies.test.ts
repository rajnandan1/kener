import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/db/db", () => ({ default: {} }));
vi.mock("$lib/server/controllers/oidcController", () => ({ GetOidcSettings: async () => ({}) }));

import { actions as logoutActions } from "./logout/+page.server";
import { load as loadInvitation } from "./invitation/+page.server";
import { GET as oidcCallback } from "./oidc/callback/+server";

// A browser drops a Secure cookie sent over plain HTTP, and it deletes a cookie only when the path matches
// the one it was set with. The fake below applies SvelteKit's default: Secure on every host but localhost.
const deployments = [
  { name: "plain HTTP on an IP address", origin: "http://192.168.0.10:3000", base: "", path: "/", secure: false },
  { name: "HTTPS", origin: "https://status.example.com", base: "", path: "/", secure: true },
  { name: "a base path", origin: "https://example.com", base: "/status", path: "/status", secure: true },
];

const routes: { name: string; cookies: string[]; run: (event: never) => unknown }[] = [
  { name: "logout", cookies: ["kener-user"], run: logoutActions.default },
  { name: "invitation", cookies: ["kener-user"], run: loadInvitation },
  { name: "oidc callback", cookies: ["oidc-state", "oidc-nonce", "oidc-code-verifier"], run: oidcCallback },
];

afterEach(() => vi.unstubAllEnvs());

describe.each(deployments)("cookies deleted on $name", ({ origin, base, path, secure }) => {
  it.each(routes)("$name deletes with the attributes the cookie was set with", async ({ cookies, run }) => {
    vi.stubEnv("ORIGIN", origin);
    vi.stubEnv("KENER_BASE_PATH", base);
    const deleted: Record<string, unknown> = {};
    const event = {
      url: new URL(origin),
      cookies: {
        get: () => undefined,
        delete: (name: string, { path, secure = true }: { path: string; secure?: boolean }) => {
          deleted[name] = { path, secure };
        },
      },
    };

    // logout ends in a redirect and the callback in a 400; only the cookies matter here
    await Promise.resolve(run(event as never)).catch(() => {});

    expect(deleted).toEqual(Object.fromEntries(cookies.map((name) => [name, { path, secure }])));
  });
});
