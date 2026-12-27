import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  tokenData: null as { type: string; email?: string; validTill?: number } | null,
  user: null as { id: number; email: string; name: string; is_active: number; auth_provider: string } | null,
  passwordHash: null as { password_hash: string } | null,
}));

vi.mock("$lib/server/db/db", () => ({
  default: {
    getUserByEmail: vi.fn(async () => state.user),
  },
}));
vi.mock("$lib/server/controllers/oidcController", () => ({ GetOidcSettings: async () => ({}) }));
vi.mock("$lib/server/controllers/commonController", async (importOriginal) => {
  const actual = await importOriginal<typeof import("$lib/server/controllers/commonController")>();
  return {
    ...actual,
    VerifyToken: vi.fn(async () => state.tokenData),
  };
});
vi.mock("$lib/server/controllers/userController", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/server/controllers/userController")>()),
  GetUserPasswordHashById: vi.fn(async () => state.passwordHash),
}));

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

const routes: { name: string; cookies: string[]; search?: string; run: (event: never) => unknown }[] = [
  { name: "logout", cookies: ["kener-user"], run: logoutActions.default },
  { name: "invitation", cookies: ["kener-user"], search: "?view=confirm_token&token=valid-token", run: loadInvitation },
  { name: "oidc callback", cookies: ["oidc-state", "oidc-nonce", "oidc-code-verifier"], run: oidcCallback },
];

afterEach(() => {
  vi.unstubAllEnvs();
  state.tokenData = null;
  state.user = null;
  state.passwordHash = null;
});

describe.each(deployments)("cookies deleted on $name", ({ origin, base, path, secure }) => {
  it.each(routes)(
    "$name deletes with the attributes the cookie was set with",
    async ({ cookies, search = "", run }) => {
      vi.stubEnv("ORIGIN", origin);
      vi.stubEnv("KENER_BASE_PATH", base);
      state.tokenData = { type: "invitation", email: "invitee@example.com", validTill: Date.now() + 60_000 };
      state.user = { id: 1, email: "invitee@example.com", name: "Invitee", is_active: 1, auth_provider: "local" };
      state.passwordHash = { password_hash: "" };
      const deleted: Record<string, unknown> = {};
      const event = {
        url: new URL(`${origin}${base}${search}`),
        request: new Request(origin, { method: "POST", body: new URLSearchParams() }),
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
    },
  );
});

describe("invitation route preserves kener-user on invalid invitations", () => {
  const cases = [
    {
      name: "missing token",
      search: "",
      setup: () => {},
    },
    {
      name: "invalid token",
      search: "?view=confirm_token&token=bad",
      setup: () => {
        state.tokenData = null;
      },
    },
    {
      name: "expired token",
      search: "?view=confirm_token&token=expired",
      setup: () => {
        state.tokenData = { type: "invitation", email: "invitee@example.com", validTill: Date.now() - 1_000 };
      },
    },
    {
      name: "missing user",
      search: "?view=confirm_token&token=no-user",
      setup: () => {
        state.tokenData = { type: "invitation", email: "invitee@example.com", validTill: Date.now() + 60_000 };
        state.user = null;
      },
    },
    {
      name: "already accepted invitation",
      search: "?view=confirm_token&token=used",
      setup: () => {
        state.tokenData = { type: "invitation", email: "invitee@example.com", validTill: Date.now() + 60_000 };
        state.user = { id: 1, email: "invitee@example.com", name: "Invitee", is_active: 1, auth_provider: "local" };
        state.passwordHash = { password_hash: "hashed" };
      },
    },
  ];

  it.each(cases)("does not delete kener-user when $name", async ({ search, setup }) => {
    vi.stubEnv("ORIGIN", "https://status.example.com");
    vi.stubEnv("KENER_BASE_PATH", "");
    setup();
    const deleted: Record<string, unknown> = {};
    const event = {
      url: new URL(`https://status.example.com/account/invitation${search}`),
      cookies: {
        get: () => undefined,
        delete: (name: string, opts: unknown) => {
          deleted[name] = opts;
        },
      },
    };
    const result = await loadInvitation(event as never);
    expect(result).toMatchObject({ valid: false });
    expect(deleted).toEqual({});
  });
});
