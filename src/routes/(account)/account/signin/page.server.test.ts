import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ passwordMatches: true, users: 1 }));

vi.mock("$lib/server/controllers/oidcController", () => ({ GetOidcSettings: async () => null }));
vi.mock("$lib/server/controllers/userController", () => ({
  GetUsersCount: async () => ({ count: state.users }),
  GetUserByEmail: async () => ({ id: 1, auth_provider: "local", is_active: 1, role_ids: ["admin"] }),
  GetUserPasswordHashById: async () => ({ password_hash: "hash" }),
  CreateFirstUser: vi.fn(),
}));
vi.mock("$lib/server/controllers/commonController", () => ({
  VerifyPassword: async () => state.passwordMatches,
  GenerateSessionToken: async () => "token",
  CookieConfig: () => ({ name: "kener-user", path: "/" }),
}));

import { actions, load } from "./+page.server";

const DASHBOARD = "/manage/app/site-configurations";
const urlWith = (query: string) => new URL(`http://localhost/account/signin${query}`);

const login = (query: string) => {
  const body = new FormData();
  body.set("email", "admin@example.com");
  body.set("password", "local-test-password");
  return actions.login({
    url: urlWith(query),
    request: new Request("http://localhost/account/signin", { method: "POST", body }),
    cookies: { set: vi.fn() },
  } as never);
};

const open = async (query: string, loggedInUser: object | null) =>
  load({ url: urlWith(query), parent: async () => ({ loggedInUser, isSetupComplete: true }) } as never);

beforeEach(() => {
  state.passwordMatches = true;
  state.users = 1;
  // vite.config.ts loads .env, so a developer's base path would reach the redirects.
  vi.stubEnv("KENER_BASE_PATH", "");
});

afterEach(() => vi.unstubAllEnvs());

describe("login action", () => {
  it("returns to the page in next, after a wrong password first", async () => {
    state.passwordMatches = false;
    await expect(login("?/login&next=%2Fmonitors%2Fapi")).resolves.toMatchObject({ status: 401 });

    state.passwordMatches = true;
    await expect(login("?/login&next=%2Fmonitors%2Fapi")).rejects.toMatchObject({
      status: 302,
      location: "/monitors/api",
    });
  });

  it("follows next only to a page of this site", async () => {
    await expect(login("?/login&next=%2F")).rejects.toMatchObject({ location: "/" });

    for (const query of ["?/login", "?/login&next=https%3A%2F%2Fevil.example", "?/login&next=%2F%2Fevil.example"]) {
      await expect(login(query)).rejects.toMatchObject({ status: 302, location: DASHBOARD });
    }
  });
});

describe("load", () => {
  it("sends a signed-in visitor to next when it is a page of this site", async () => {
    await expect(open("?next=%2Fteam", { id: 1 })).rejects.toMatchObject({ status: 302, location: "/team" });
    await expect(open("?next=%2Faccount%2Flogout", { id: 1 })).rejects.toMatchObject({ location: DASHBOARD });
  });

  // The form action replaces the query string, so the page needs the value to post it again.
  it("gives the page the checked path, also while the URL names the action", async () => {
    await expect(open("?/login&next=%2Fteam", null)).resolves.toMatchObject({ returnPath: "/team" });
  });

  // PostgreSQL returns a count as text.
  it.each([
    [0, false],
    ["0", false],
    ["2", true],
  ])("tells the page whether an account exists: %j gives %s", async (users, isAdminAccountCreated) => {
    state.users = users as number;
    await expect(open("", null)).resolves.toMatchObject({ isAdminAccountCreated });
  });
});
