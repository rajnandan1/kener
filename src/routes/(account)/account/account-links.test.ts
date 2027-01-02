import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { Knex } from "knex";
import { inspect } from "node:util";

// TEST_DATABASE_URL=postgresql://… or mysql://… runs this file on that engine instead of in-memory SQLite.
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock("$lib/server/db/db", async () => {
  const { default: DbImpl } = await import("$lib/server/db/dbimpl");
  if (process.env.TEST_DATABASE_URL) {
    const { default: knexOb } = await import("../../../../knexfile");
    return { default: new DbImpl(knexOb) };
  }
  return {
    default: new DbImpl({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true }),
  };
});
vi.mock("$lib/server/notification/email_notification", () => ({ default: vi.fn() }));
vi.mock("$lib/server/queues/alertingQueue", () => ({ default: { push: vi.fn() } }));

import db from "$lib/server/db/db";
import * as tokens from "$lib/server/controllers/commonController";
import { GenerateOidcSession } from "$lib/server/controllers/oidcController";
import { GetLayoutServerData } from "$lib/server/controllers/layoutController";
import { SendVerificationEmail } from "$lib/server/controllers/userController";
import sendEmail from "$lib/server/notification/email_notification";
import { seed as seedPermissions } from "../../../../seeds/permissions";
import { seed as seedRoles } from "../../../../seeds/roles";
import { seed as seedSiteData } from "../../../../seeds/site_data";
import { POST as manageApi } from "../../(manage)/manage/api/+server";
import { actions as signin } from "./signin/+page.server";
import { actions as logout } from "./logout/+page.server";
import { load as loadInvitation } from "./invitation/+page.server";
import { POST as acceptInvitation } from "./invitation/api/accept-invitation/+server";
import { load as loadVerify } from "./verify/+page.server";
import { POST as forgotPassword } from "./forgot/api/fogot-password/+server";
import { POST as passwordReset } from "./forgot/api/password-reset/+server";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;

const ADMIN = "admin@example.com";
const USER = "user@example.com";
const PASSWORD = "FirstPassw0rd";
const NEW_PASSWORD = "SecondPassw0rd";

type Jar = ReturnType<typeof browser>;
const browser = () => {
  const values = new Map<string, string>();
  const options = new Map<string, unknown>();
  return {
    values,
    options,
    get: (name: string) => values.get(name),
    set: (name: string, value: string, opts: unknown) => {
      values.set(name, value);
      options.set(name, opts);
    },
    delete: (name: string) => values.delete(name),
  };
};

const jsonRequest = (body: unknown) => new Request("http://localhost", { method: "POST", body: JSON.stringify(body) });
const answer = async (response: Response) => ({ status: response.status, body: await response.json() });

async function signIn(email: string, password: string, jar: Jar = browser()) {
  const form = new FormData();
  form.set("email", email);
  form.set("password", password);
  const url = new URL("http://localhost/account/signin?/login");
  const request = new Request(url, { method: "POST", body: form });
  const result = await Promise.resolve(signin.login({ url, request, cookies: jar } as never)).catch(
    (redirect: unknown) => redirect,
  );
  return { jar, status: (result as { status: number }).status };
}

const manage = async (jar: Jar, action: string, data: Record<string, unknown> = {}) =>
  answer(
    await manageApi({
      request: jsonRequest({ action, data }),
      cookies: jar,
      url: new URL("http://localhost/manage/api"),
    } as never),
  );
const accept = async (receivedToken: string, newPassword = PASSWORD) =>
  answer(await acceptInvitation({ request: jsonRequest({ receivedToken, newPassword }) } as never));
const reset = async (receivedToken: string, newPassword = NEW_PASSWORD) =>
  answer(await passwordReset({ request: jsonRequest({ receivedToken, newPassword }) } as never));
const forgot = async (email: string) => answer(await forgotPassword({ request: jsonRequest({ email }) } as never));
const openInvitation = (token: string) =>
  loadInvitation({
    url: new URL(`http://localhost/account/invitation?view=confirm_token&token=${token}`),
    cookies: browser(),
  } as never);
const openVerification = async (token: string) =>
  await Promise.resolve(
    loadVerify({ url: new URL(`http://localhost/account/verify?view=confirm_token&token=${token}`) } as never),
  ).catch((redirect: unknown) => redirect);

/** The token in the link of the newest email. */
function emailedToken(): string {
  const variables = vi.mocked(sendEmail).mock.calls.at(-1)![2] as unknown as Record<string, string>;
  const link = variables.invitation_link ?? variables.verification_link ?? variables.reset_link;
  return new URL(link, "http://localhost").searchParams.get("token")!;
}

const row = async (email: string) => await knex("users").where({ email }).first();
let admin: Jar;

async function invite(email = USER) {
  const { status, body } = await manage(admin, "createNewUser", { email, name: "Test User", role_ids: ["member"] });
  expect(status, JSON.stringify(body)).toBe(200);
  return emailedToken();
}
async function addUser(email = USER) {
  expect((await accept(await invite(email))).status).toBe(200);
}
const setActive = async (email: string, is_active: number) =>
  expect(
    (await manage(admin, "manualUpdate", { id: (await row(email)).id, updateType: "is_active", is_active })).status,
  ).toBe(200);
async function resetLink(email = USER) {
  expect(await forgot(email)).toEqual({ status: 200, body: { success: true } });
  return emailedToken();
}
async function addSsoUser(email = "sso@example.com") {
  await db.insertUser({
    email,
    name: "SSO User",
    password_hash: "",
    role_ids: ["member"],
    auth_provider: "oidc",
    oidc_sub: email,
  });
  return (await db.getUserByEmail(email))!;
}

beforeAll(async () => {
  await knex.migrate.latest({
    migrationSource: {
      getMigrations: async () => Object.keys(migrations).sort(),
      getMigrationName: (name: string) => name.slice("/migrations/".length),
      getMigration: async (name: string) => migrations[name],
    },
  });
  await seedPermissions(knex);
  await seedRoles(knex);
  await knex("site_data").del(); // another test file can leave settings that turn local sign-in off
  await seedSiteData(knex);
  for (const template_id of ["invite_user", "verify_email", "forgot_password"]) {
    await knex("general_email_templates")
      .insert({ template_id, template_subject: "Subject" })
      .onConflict("template_id")
      .ignore();
  }
}, 60_000);

beforeEach(async () => {
  vi.stubEnv("KENER_BASE_PATH", "");
  await knex("users_roles").del();
  await knex("users").del();
  await db.insertUser({
    email: ADMIN,
    name: "Admin",
    password_hash: await tokens.HashPassword(PASSWORD),
    role_ids: ["admin"],
  });
  const { jar, status } = await signIn(ADMIN, PASSWORD);
  expect(status).toBe(302);
  admin = jar;
  vi.mocked(sendEmail).mockClear();
});

afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await knex.destroy();
});

describe("each emailed link has one purpose", () => {
  it("accepts an invitation, a verification and a reset link for their own purpose", async () => {
    const invitation = await invite();
    expect(await openInvitation(invitation)).toMatchObject({ valid: true, email: USER });
    expect(await accept(invitation)).toEqual({ status: 200, body: { success: true } });

    await knex("users").where({ email: USER }).update({ is_verified: 0 });
    await SendVerificationEmail((await row(USER)).id, (await row(ADMIN)).id);
    expect(await openVerification(emailedToken())).toMatchObject({ status: 302 });
    expect(Number((await row(USER)).is_verified)).toBe(1);

    expect((await reset(await resetLink())).status).toBe(200);
    expect((await signIn(USER, NEW_PASSWORD)).status).toBe(302);
  });

  it("does not take a verification link or an untyped link as an invitation", async () => {
    await invite();
    await SendVerificationEmail((await row(USER)).id, (await row(ADMIN)).id);
    const untyped = await tokens.GenerateToken({ email: USER, validTill: Date.now() + 60_000 });

    for (const token of [emailedToken(), untyped]) {
      expect(await openInvitation(token)).toMatchObject({ valid: false });
      expect((await accept(token)).status).toBe(400);
    }
    expect((await row(USER)).password_hash).toBe("");
  });

  it("does not take an invitation or an untyped link as a verification", async () => {
    const invitation = await invite();
    const untyped = await tokens.GenerateToken({ email: USER, validTill: Date.now() + 60_000 });

    for (const token of [invitation, untyped]) {
      expect(await openVerification(token)).toMatchObject({ valid: false });
    }
    expect(Number((await row(USER)).is_verified)).toBe(0);
  });

  it("does not take another kind of token as a reset link", async () => {
    await addUser();
    const { password_hash } = await row(USER);
    // Everything a reset link holds, except the type.
    const claims = { email: USER, generatedAt: Date.now(), passwordTag: tokens.PasswordTag?.(password_hash) };

    for (const type of [undefined, "invitation", "email_verification", "session"]) {
      expect((await reset(await tokens.GenerateToken({ ...claims, type }))).status, String(type)).toBe(400);
    }
    expect((await row(USER)).password_hash).toBe(password_hash);
  });
});

describe("deactivation", () => {
  it("stops a pending invitation until the user is activated again", async () => {
    const invitation = await invite();
    expect(Number((await row(USER)).is_active)).toBe(1);
    await setActive(USER, 0);

    expect(await openInvitation(invitation)).toMatchObject({ valid: false });
    expect((await accept(invitation)).status).toBe(400);
    expect(await row(USER)).toMatchObject({ is_active: 0, password_hash: "" });

    await setActive(USER, 1);
    expect(await openInvitation(invitation)).toMatchObject({ valid: true });
    expect((await accept(invitation)).status).toBe(200);
    expect((await signIn(USER, PASSWORD)).status).toBe(302);
  });

  it("refuses to resend the invitation", async () => {
    await invite();
    await setActive(USER, 0);
    vi.mocked(sendEmail).mockClear();

    const { body } = await manage(admin, "resendInvitation", { email: USER });

    expect(body.error).toBe("This user is deactivated. Activate the user, then resend the invitation.");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("stops a reset link that was sent before it", async () => {
    await addUser();
    const link = await resetLink();
    const { password_hash } = await row(USER);
    await setActive(USER, 0);

    expect((await reset(link)).status).toBe(400);
    expect(await row(USER)).toMatchObject({ is_active: 0, password_hash });

    await setActive(USER, 1);
    expect((await reset(link)).status).toBe(400);
    expect(await row(USER)).toMatchObject({ is_active: 1, password_hash });

    expect((await reset(await resetLink())).status).toBe(200);
    expect((await signIn(USER, NEW_PASSWORD)).status).toBe(302);
  });
});

describe("the first password", () => {
  it("is not set on an SSO account by an invitation", async () => {
    const { email } = await addSsoUser();
    const token = await tokens.GenerateToken({ type: "invitation", email, validTill: Date.now() + 60_000 });

    expect(await openInvitation(token)).toMatchObject({ valid: false });
    expect((await accept(token)).status).toBe(400);
    expect((await manage(admin, "resendInvitation", { email })).body.error).toContain("SSO");
    expect((await row(email)).password_hash).toBe("");
  });

  it("is set once when an invitation is accepted twice at the same time", async () => {
    const invitation = await invite();
    const passwords = [PASSWORD, NEW_PASSWORD];

    const results = await Promise.all(passwords.map((password) => accept(invitation, password)));

    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    const winner = passwords[results.findIndex((r) => r.status === 200)];
    expect((await signIn(USER, winner)).status).toBe(302);
  });

  it("is not set by a reset link", async () => {
    await invite();
    const { email: sso } = await addSsoUser();
    await addUser("off@example.com");
    await setActive("off@example.com", 0);
    vi.mocked(sendEmail).mockClear();

    for (const email of [USER, sso, "off@example.com"]) {
      const { password_hash } = await row(email);
      expect(await forgot(email), email).toEqual({ status: 200, body: { success: true } });
      const token = await tokens.GenerateToken({
        type: "password_reset",
        email,
        generatedAt: Date.now(),
        passwordTag: tokens.PasswordTag?.(password_hash),
      });
      expect((await reset(token)).status, email).toBe(400);
      expect((await row(email)).password_hash).toBe(password_hash);
    }
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("is not set by a reset link on an SSO account that holds a password", async () => {
    await addUser();
    const link = await resetLink();
    await knex("users").where({ email: USER }).update({ auth_provider: "oidc" });
    vi.mocked(sendEmail).mockClear();

    expect((await reset(link)).status).toBe(400);
    expect((await forgot(USER)).status).toBe(200);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("still tells a person who mistyped the address", async () => {
    expect(await forgot("nobody@example.com")).toEqual({ status: 401, body: { error: "User does not exist" } });
  });
});

describe("a password reset link", () => {
  it("works one time", async () => {
    await addUser();
    const link = await resetLink();

    expect((await reset(link)).status).toBe(200);
    expect((await reset(link, "ThirdPassw0rd")).status).toBe(400);
    expect((await signIn(USER, NEW_PASSWORD)).status).toBe(302);
  });

  it("stops after a password change that did not use it", async () => {
    await addUser();
    const link = await resetLink();
    const { jar } = await signIn(USER, PASSWORD);
    await manage(jar, "updatePassword", { newPassword: NEW_PASSWORD, newPlainPassword: NEW_PASSWORD });

    expect((await reset(link, "ThirdPassw0rd")).status).toBe(400);
    expect((await signIn(USER, NEW_PASSWORD)).status).toBe(302);
  });

  it("lets one of two requests at the same time win", async () => {
    await addUser();
    const link = await resetLink();
    const passwords = [NEW_PASSWORD, "ThirdPassw0rd"];

    const results = await Promise.all(passwords.map((password) => reset(link, password)));

    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    const winner = passwords[results.findIndex((r) => r.status === 200)];
    expect((await signIn(USER, winner)).status).toBe(302);
  });

  it.each([
    [0, 200],
    [1, 400],
  ])("without a session version, answers a user at version %i with %i", async (session_version, status) => {
    await addUser();
    await knex("users").where({ email: USER }).update({ session_version });
    const { password_hash } = await row(USER);
    const token = await tokens.GenerateToken({
      type: "password_reset",
      email: USER,
      generatedAt: Date.now(),
      passwordTag: tokens.PasswordTag(password_hash),
    });

    expect((await reset(token)).status).toBe(status);
  });

  it("does not hold the password hash", async () => {
    await addUser();
    const { password_hash } = await row(USER);
    const { jar } = await signIn(USER, PASSWORD);

    for (const token of [await resetLink(), jar.get("kener-user")!]) {
      const claims = await tokens.VerifyToken(token);
      expect(claims).toMatchObject({ passwordTag: expect.stringMatching(/^[0-9a-f]{128}$/) });
      expect(JSON.stringify(claims)).not.toContain(password_hash);
    }
  });
});

describe("a password change ends the other sessions", () => {
  const signedIn = async (jar: Jar) => (await manage(jar, "getUsers")).status === 200;

  it("keeps the browser that changed its own password signed in", async () => {
    vi.stubEnv("KENER_BASE_PATH", "/status");
    vi.stubEnv("ORIGIN", "https://example.com");
    await addUser();
    const { jar } = await signIn(USER, PASSWORD);
    const other = (await signIn(USER, PASSWORD)).jar;
    const cookieFromSignIn = jar.options.get("kener-user");
    jar.options.clear();

    const { status, body } = await manage(jar, "updatePassword", {
      newPassword: NEW_PASSWORD,
      newPlainPassword: NEW_PASSWORD,
    });

    expect({ status, body }).toEqual({ status: 200, body: { success: true } });
    expect(jar.options.get("kener-user")).toEqual(cookieFromSignIn);
    expect(cookieFromSignIn).toMatchObject({ path: "/status", secure: true, httpOnly: true, sameSite: "lax" });
    expect(await signedIn(jar)).toBe(true);
    expect((await manage(other, "getUsers")).status).toBe(401);
  });

  it("leaves the sessions alone when the change is refused", async () => {
    await addUser();
    const { jar } = await signIn(USER, PASSWORD);
    const before = jar.get("kener-user");

    await manage(jar, "updatePassword", { newPassword: NEW_PASSWORD, newPlainPassword: "Different1" });

    expect(jar.get("kener-user")).toBe(before);
    expect(await signedIn(jar)).toBe(true);
  });

  it("ends them after a change by an admin and after a reset", async () => {
    await addUser();
    const first = (await signIn(USER, PASSWORD)).jar;
    const password = { password: NEW_PASSWORD, passwordPlain: NEW_PASSWORD };
    expect(
      (await manage(admin, "manualUpdate", { id: (await row(USER)).id, updateType: "password", ...password })).status,
    ).toBe(200);
    expect(await signedIn(first)).toBe(false);
    expect(await signedIn(admin)).toBe(true);

    const second = (await signIn(USER, NEW_PASSWORD)).jar;
    expect(await signedIn(second)).toBe(true);
    expect((await reset(await resetLink(), "ThirdPassw0rd")).status).toBe(200);
    expect(await signedIn(second)).toBe(false);
  });

  it("refuses a session token from before the update", async () => {
    await addUser();
    const jar = browser();
    const user = (await db.getUserByEmail(USER))!;
    jar.values.set("kener-user", await tokens.GenerateToken({ ...user, type: "session" }));

    expect(await signedIn(jar)).toBe(false);
  });

  it("does not move a session to another account that gets the same address", async () => {
    const jar = browser();
    const first = await addSsoUser();
    jar.values.set("kener-user", (await GenerateOidcSession(first, "https:")).token);
    expect(await signedIn(jar)).toBe(true);
    await knex("users").where({ id: first.id }).update({ email: "moved@example.com", oidc_sub: "moved" });

    expect((await addSsoUser(first.email)).id).not.toBe(first.id);

    expect(await signedIn(jar)).toBe(false);
  });

  it("keeps an SSO session working", async () => {
    const user = await addSsoUser();
    const jar = browser();
    jar.values.set("kener-user", (await GenerateOidcSession(user, "https:")).token);

    expect(await signedIn(jar)).toBe(true);
  });

  it("signs in the first user after sign-up, without the password hash in the page data", async () => {
    await knex("users_roles").del();
    await knex("users").del();
    const form = new FormData();
    for (const [key, value] of Object.entries({ name: "Owner", email: ADMIN, password: PASSWORD }))
      form.set(key, value);
    const jar = browser();
    const request = new Request("http://localhost/account/signin", { method: "POST", body: form });
    await expect(signin.signup({ request, cookies: jar, url: new URL(request.url) } as never)).rejects.toMatchObject({
      status: 302,
    });

    const { loggedInUser } = await GetLayoutServerData(jar as never, new Request("http://localhost/"));
    expect(loggedInUser).toMatchObject({ email: ADMIN });
    expect(loggedInUser).not.toHaveProperty("password_hash");
  });
});

describe("ending sessions", () => {
  const signedIn = async (jar: Jar) => (await manage(jar, "getUsers")).status === 200;
  const copy = (jar: Jar) => {
    const other = browser();
    other.values.set("kener-user", jar.get("kener-user")!);
    return other;
  };
  const logOut = async (jar: Jar, fields: Record<string, string> = {}) => {
    const request = new Request("http://localhost/account/logout", {
      method: "POST",
      body: new URLSearchParams(fields),
    });
    await expect(logout.default({ request, cookies: jar, url: new URL(request.url) } as never)).rejects.toMatchObject({
      status: 302,
      location: "/account/signin",
    });
    expect(jar.get("kener-user")).toBeUndefined();
  };
  /** A session as v4.3.7 signed it: the password tag, and no session version. */
  const oldSession = async (email: string) => {
    const user = (await db.getUserByEmail(email))!;
    const { password_hash } = await row(email);
    const jar = browser();
    jar.values.set(
      "kener-user",
      await tokens.GenerateToken({ ...user, type: "session", passwordTag: tokens.PasswordTag(password_hash) }),
    );
    return jar;
  };

  it("ends the sessions from before a deactivation for good", async () => {
    await addUser();
    const before = (await signIn(USER, PASSWORD)).jar;
    const old = await oldSession(USER);
    expect([await signedIn(before), await signedIn(old)]).toEqual([true, true]);

    await setActive(USER, 0);
    await setActive(USER, 1);

    expect([await signedIn(before), await signedIn(old)]).toEqual([false, false]);
    expect(await signedIn((await signIn(USER, PASSWORD)).jar)).toBe(true);
    expect(await signedIn(admin)).toBe(true);
  });

  it("ends one browser with Log out, and every browser and copy with Log out everywhere", async () => {
    await addUser();
    const first = (await signIn(USER, PASSWORD)).jar;
    const second = (await signIn(USER, PASSWORD)).jar;
    const copied = copy(first);

    await logOut(first);
    expect([await signedIn(second), await signedIn(copied)]).toEqual([true, true]);

    await logOut(copy(second), { everywhere: "1" });
    expect([await signedIn(second), await signedIn(copied)]).toEqual([false, false]);
    expect(await signedIn(admin)).toBe(true);
    expect(await signedIn((await signIn(USER, PASSWORD)).jar)).toBe(true);
  });

  it("stops a reset link that was sent before Log out everywhere", async () => {
    await addUser();
    const link = await resetLink();
    const { password_hash } = await row(USER);

    await logOut((await signIn(USER, PASSWORD)).jar, { everywhere: "1" });

    expect((await reset(link)).status).toBe(400);
    expect(await row(USER)).toMatchObject({ password_hash });
    expect((await reset(await resetLink())).status).toBe(200);
  });

  it("changes nothing with Log out everywhere from a session that has ended", async () => {
    await addUser();
    const ended = (await signIn(USER, PASSWORD)).jar;
    await logOut(copy(ended), { everywhere: "1" });
    expect(await signedIn(copy(ended))).toBe(false);
    const current = (await signIn(USER, PASSWORD)).jar;

    await logOut(ended, { everywhere: "1" });
    await logOut(browser(), { everywhere: "1" });

    expect(await signedIn(current)).toBe(true);
  });

  it("works for an SSO user", async () => {
    const jar = browser();
    jar.values.set("kener-user", (await GenerateOidcSession(await addSsoUser(), "https:")).token);
    const copied = copy(jar);

    await logOut(jar, { everywhere: "1" });

    expect(await signedIn(copied)).toBe(false);
    const again = browser();
    again.values.set(
      "kener-user",
      (await GenerateOidcSession((await db.getUserByEmail("sso@example.com"))!, "https:")).token,
    );
    expect(await signedIn(again)).toBe(true);
  });

  it("keeps the changer signed in after a password change once the version has moved", async () => {
    await addUser();
    const first = (await signIn(USER, PASSWORD)).jar;
    const copied = copy(first);
    await logOut(first, { everywhere: "1" });
    expect(await signedIn(copied)).toBe(false);
    const { jar } = await signIn(USER, PASSWORD);

    await manage(jar, "updatePassword", { newPassword: NEW_PASSWORD, newPlainPassword: NEW_PASSWORD });

    expect(await signedIn(jar)).toBe(true);
  });

  it.each(["text/plain", "multipart/form-data", "multipart/form-data; boundary=x"])(
    "logs out this browser when the %s body cannot be read",
    async (type) => {
      const jar = copy(admin);
      const request = new Request("http://localhost/account/logout", {
        method: "POST",
        headers: { "content-type": type },
        body: "broken",
      });

      await expect(logout.default({ request, cookies: jar, url: new URL(request.url) } as never)).rejects.toMatchObject(
        { status: 302 },
      );

      expect(jar.get("kener-user")).toBeUndefined();
      expect(await signedIn(admin)).toBe(true);
    },
  );

  it("gives a password change no newer session than the one that made the request", async () => {
    await addUser();
    const { jar } = await signIn(USER, PASSWORD);
    const before = jar.get("kener-user");
    const { id } = await row(USER);
    const permissions = db.getUserPermissionIds;
    // A "Log out everywhere" that completes right after the session check of the password change
    const spy = vi.spyOn(db, "getUserPermissionIds").mockImplementationOnce(async (userId) => {
      await db.endUserSessions(id);
      return permissions(userId);
    });
    onTestFinished(() => spy.mockRestore());

    const { status } = await manage(jar, "updatePassword", {
      newPassword: NEW_PASSWORD,
      newPlainPassword: NEW_PASSWORD,
    });

    expect(status).toBe(200);
    expect(jar.get("kener-user")).not.toBe(before);
    expect(await signedIn(jar)).toBe(false);
  });

  it("keeps the session version out of user records and page data", async () => {
    await addUser();
    const { jar } = await signIn(USER, PASSWORD);
    await logOut(copy(jar), { everywhere: "1" });
    expect(Number((await row(USER)).session_version)).toBe(1);

    const { loggedInUser } = await GetLayoutServerData(admin as never, new Request("http://localhost/"));
    const { body } = await manage(admin, "getUsers");

    expect(JSON.stringify([loggedInUser, body, await db.getUserByEmail(USER)])).not.toMatch(/session_?version/i);
  });
});

describe("a password write", () => {
  it("does not show the password hash when the database fails", async () => {
    await addUser();
    const { password_hash } = await row(USER);
    const { jar } = await signIn(USER, PASSWORD);
    const link = await resetLink();
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error")].map((log) => log.mockImplementation(() => {}));
    // Only writes use now(), so the account is still found and the write itself fails in the database.
    const now = vi
      .spyOn(Object.getPrototypeOf(knex.fn), "now")
      .mockImplementation(() => knex.raw("no_such_function()"));

    onTestFinished(() => [now, ...logs].forEach((spy) => spy.mockRestore()));

    const change = await manage(jar, "updatePassword", { newPassword: NEW_PASSWORD, newPlainPassword: NEW_PASSWORD });
    const resetAnswer = await reset(link);
    const logged = logs.map((log) => log.mock.calls);

    expect(change).toEqual({
      status: 500,
      body: { error: "The password could not be saved because of a database error" },
    });
    expect(resetAnswer).toEqual({
      status: 500,
      body: { error: "The password could not be saved. Please try again." },
    });
    expect(logged.flat()).toHaveLength(2);
    expect(inspect(logged, { depth: null, showHidden: true })).not.toMatch(/\$2[aby]\$/);
    expect((await row(USER)).password_hash).toBe(password_hash);
  });

  it("is refused for an SSO account, by the user and by an admin", async () => {
    const user = await addSsoUser();
    const jar = browser();
    jar.values.set("kener-user", (await GenerateOidcSession(user, "https:")).token);
    const error = "This account signs in with SSO and has no password in Kener";

    const own = await manage(jar, "updatePassword", { newPassword: NEW_PASSWORD, newPlainPassword: NEW_PASSWORD });
    const password = { password: NEW_PASSWORD, passwordPlain: NEW_PASSWORD };
    const byAdmin = await manage(admin, "manualUpdate", { id: user.id, updateType: "password", ...password });

    expect([own.body, byAdmin.body]).toEqual([{ error }, { error }]);
    expect((await row(user.email)).password_hash).toBe("");
  });

  it("by an admin gives a pending local user the first password", async () => {
    await invite();
    const password = { password: NEW_PASSWORD, passwordPlain: NEW_PASSWORD };

    const { status } = await manage(admin, "manualUpdate", {
      id: (await row(USER)).id,
      updateType: "password",
      ...password,
    });

    expect(status).toBe(200);
    expect((await signIn(USER, NEW_PASSWORD)).status).toBe(302);
  });
});
