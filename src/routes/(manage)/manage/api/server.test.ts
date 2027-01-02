import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Knex } from "knex";
import type { Cookies } from "@sveltejs/kit";

// TEST_DATABASE_URL=postgresql://… or mysql://… runs this file on that engine instead of in-memory SQLite.
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});
vi.mock("$lib/server/db/db", async () => {
  const { default: DbImpl } = await import("$lib/server/db/dbimpl");
  if (process.env.TEST_DATABASE_URL) {
    const { default: knexOb } = await import("../../../../../knexfile");
    return { default: new DbImpl(knexOb) };
  }
  return {
    default: new DbImpl({ client: "better-sqlite3", connection: { filename: ":memory:" }, useNullAsDefault: true }),
  };
});
vi.mock("$lib/server/notification/email_notification", () => ({ default: vi.fn() }));
vi.mock("$lib/server/queues/alertingQueue", () => ({ default: { push: vi.fn() } }));
const { discovery } = vi.hoisted(() => ({
  discovery: vi.fn(async () => ({ serverMetadata: () => ({ issuer: "https://idp.example.com" }) })),
}));
vi.mock("openid-client", async (importOriginal) => ({ ...(await importOriginal<object>()), discovery }));
const { listContainers } = vi.hoisted(() => ({ listContainers: vi.fn(async () => ({ data: [] })) }));
vi.mock("$lib/server/docker", async (importOriginal) => ({ ...(await importOriginal<object>()), listContainers }));

import db from "$lib/server/db/db";
import { GenerateSessionToken, VerifyPassword } from "$lib/server/controllers/commonController";
import sendEmail from "$lib/server/notification/email_notification";
import { seed as seedPermissions } from "../../../../../seeds/permissions";
import { seed as seedRoles } from "../../../../../seeds/roles";
import { seed as seedSiteData } from "../../../../../seeds/site_data";
import { siteDataKeys } from "$lib/server/controllers/siteDataKeys";
import { GetMonitorsParsed } from "$lib/server/controllers/monitorsController";
import { SQL_DB_TYPE_RULE } from "$lib/anywhere";
import * as v4Monitors from "../../../(api)/api/v4/monitors/+server";
import * as v4Monitor from "../../../(api)/api/v4/monitors/[monitor_tag]/+server";
import { POST } from "./+server";

const migrations = import.meta.glob<Knex.Migration>("/migrations/*.ts", { eager: true });
const knex = (db as unknown as { knex: Knex }).knex;
const SEEDED_ONCE = new Set(["knex_migrations", "knex_migrations_lock", "permissions", "roles", "roles_permissions"]);
const client = knex.client.config.client as string;
const MASK = "********";

async function clearTables(): Promise<void> {
  if (client === "pg") {
    const { rows }: { rows: { tablename: string }[] } = await knex.raw(
      "select tablename from pg_tables where schemaname = current_schema()",
    );
    const names = rows.map((r) => r.tablename).filter((name) => !SEEDED_ONCE.has(name));
    await knex.raw(`truncate table ${names.map(() => "??").join(", ")} restart identity cascade`, names);
  } else if (client === "mysql2") {
    const [rows] = (await knex.raw("show tables")) as [Record<string, string>[]];
    const names = rows.map((r) => Object.values(r)[0]).filter((name) => !SEEDED_ONCE.has(name));
    await knex.transaction(async (trx) => {
      await trx.raw("set foreign_key_checks = 0");
      for (const name of names) await trx.raw("truncate table ??", [name]);
      await trx.raw("set foreign_key_checks = 1");
    });
  } else {
    const tables: { name: string }[] = await knex.raw(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%'",
    );
    for (const { name } of tables) if (!SEEDED_ONCE.has(name)) await knex(name).del();
  }
}

const API_TYPE_DATA = {
  url: "https://internal.example.com/health",
  method: "GET",
  headers: [
    { key: "Authorization", value: "Bearer raw-header-token" },
    { key: "Accept", value: "" },
  ],
  body: '{"password":"raw-body-password"}',
  proxy: "http://user:raw-proxy-pass@proxy.example.com:3128",
  timeout: 10000,
};
const SQL_TYPE_DATA = {
  dbType: "pg",
  connectionString: "postgresql://u:raw-sql-pass@db.example.com:5432/x",
  query: "select 1",
  timeout: 5000,
};
const HEARTBEAT_TYPE_DATA = {
  degradedRemainingMinutes: 1,
  downRemainingMinutes: 2,
  secretString: "raw-heartbeat-secret",
};
const DOCKER_TYPE_DATA = {
  connectionType: "tls",
  daemon: "docker.example.com:2376",
  checkType: "daemon",
  tlsCa: "ca-pem",
  tlsCert: "cert-pem",
  tlsKey: "raw-docker-key",
  timeout: 5000,
};
const WEBHOOK_META = {
  url: "https://hooks.example.com/services/raw-webhook-path?token=raw-webhook-query",
  headers: [{ key: "Authorization", value: "Bearer raw-trigger-token" }],
  webhook_body: "{}",
};
const RAW_SECRETS = [
  "raw-header-token",
  "raw-body-password",
  "raw-proxy-pass",
  "raw-sql-pass",
  "raw-heartbeat-secret",
  "raw-docker-key",
  "raw-webhook-path",
  "raw-webhook-query",
  "raw-trigger-token",
];

type Session =
  | ("owner" | "admin" | "editor" | "member" | "role_writer" | "role_mover" | "advanced")
  | ("alert_writer" | "alert_incident" | "alert_trigger");
const ids = {} as Record<Session | "keyholder" | "spare" | "guest", number>;
let triggerId: number;
let mappingId: number;
let activeKeyId: number;
let inactiveKeyId: number;

/** Every request of this session then gets a token that is made from the stored password hash. */
async function signIn(session: Session, user: Awaited<ReturnType<typeof addUser>>) {
  ids[session] = user.id;
}

// A password change ends the sessions of the user, so each request signs in again.
async function sessionCookies(session: Session): Promise<Cookies> {
  const user = (await db.getUserById(ids[session]))!;
  const token = await GenerateSessionToken(user, (await db.getUserPasswordHashById(user.id))!.password_hash, 0);
  return { get: (name: string) => (name === "kener-user" ? token : undefined) } as unknown as Cookies;
}

async function post(session: Session, action: string, data: Record<string, unknown>) {
  const response = await POST({
    request: new Request("http://localhost/manage/api", { method: "POST", body: JSON.stringify({ action, data }) }),
    cookies: await sessionCookies(session),
  } as never);
  return { status: response.status, body: await response.json() };
}

async function dashboard(session: Session, action: string, data: Record<string, unknown>) {
  const { status, body } = await post(session, action, data);
  expect(status, `${action}: ${JSON.stringify(body)}`).toBe(200);
  return body;
}

async function addUser(name: string, roleIds: string[], is_owner = "NO") {
  const email = `${name}@example.com`;
  await knex("users").insert({ email, name, password_hash: "x", is_active: 1, is_verified: 1, is_owner });
  const user = (await db.getUserByEmail(email))!;
  for (const roles_id of roleIds) await knex("users_roles").insert({ users_id: user.id, roles_id });
  return user;
}

const leaked = (body: unknown) => RAW_SECRETS.filter((secret) => JSON.stringify(body).includes(secret));
const storedTypeData = async (tag: string) =>
  JSON.parse((await knex("monitors").where({ tag }).first()).type_data) as Record<string, unknown>;
const storedMeta = async () =>
  JSON.parse((await knex("triggers").where({ id: triggerId }).first()).trigger_meta) as Record<string, unknown>;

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
  await clearTables();
  const sessionRoles = { owner: "admin", admin: "admin", editor: "editor", member: "member" } as const;
  for (const [session, role] of Object.entries(sessionRoles) as [Session, string][]) {
    await signIn(session, await addUser(session, [role], session === "owner" ? "YES" : "NO"));
  }
  const monitor = { status: "ACTIVE", is_hidden: "NO", default_status: "UP", cron: "* * * * *" };
  await knex("monitors").insert([
    { ...monitor, tag: "secret-api", name: "API", monitor_type: "API", type_data: JSON.stringify(API_TYPE_DATA) },
    { ...monitor, tag: "secret-sql", name: "SQL", monitor_type: "SQL", type_data: JSON.stringify(SQL_TYPE_DATA) },
    {
      ...monitor,
      tag: "secret-hb",
      name: "Heartbeat",
      monitor_type: "HEARTBEAT",
      type_data: JSON.stringify(HEARTBEAT_TYPE_DATA),
    },
    {
      ...monitor,
      tag: "secret-docker",
      name: "Docker",
      monitor_type: "DOCKER",
      type_data: JSON.stringify(DOCKER_TYPE_DATA),
    },
  ]);
  await knex("triggers").insert({
    name: "hook",
    trigger_type: "webhook",
    trigger_status: "ACTIVE",
    trigger_meta: JSON.stringify(WEBHOOK_META),
  });
  triggerId = (await knex("triggers").where({ name: "hook" }).first()).id;
});

afterAll(async () => {
  await knex.destroy();
});

describe("dashboard reads mask stored monitor secrets", () => {
  it("masks every secret for a member, the heartbeat secret included", async () => {
    const monitors = await dashboard("member", "getMonitors", {});

    expect(leaked(monitors)).toEqual([]);
    const byTag = Object.fromEntries(monitors.map((m: { tag: string; type_data: string }) => [m.tag, m.type_data]));
    expect(JSON.parse(byTag["secret-api"])).toEqual({
      ...API_TYPE_DATA,
      url: `https://internal.example.com/${MASK}`,
      headers: [
        { key: "Authorization", value: MASK },
        { key: "Accept", value: "" },
      ],
      body: MASK,
      proxy: `http://proxy.example.com:3128/${MASK}`,
    });
    expect(JSON.parse(byTag["secret-sql"])).toEqual({ ...SQL_TYPE_DATA, connectionString: MASK });
    expect(JSON.parse(byTag["secret-hb"])).toEqual({ ...HEARTBEAT_TYPE_DATA, secretString: MASK });
  });

  it("shows the heartbeat secret to an editor, who needs the heartbeat URL, and masks the rest", async () => {
    const monitors = await dashboard("editor", "getMonitors", {});

    expect(leaked(monitors)).toEqual(["raw-heartbeat-secret"]);
  });

  it("keeps every stored secret when an editor saves the masked row back", async () => {
    for (const tag of ["secret-api", "secret-sql", "secret-hb"]) {
      const before = await storedTypeData(tag);
      const [row] = await dashboard("editor", "getMonitors", { tag });

      await dashboard("editor", "storeMonitorData", { ...row, status: "INACTIVE" });

      expect(await storedTypeData(tag)).toEqual(before);
    }
  });
});

describe("Docker container picker", () => {
  it("browses a saved monitor with its stored TLS key, which getMonitors masks", async () => {
    const [row] = await dashboard("editor", "getMonitors", { tag: "secret-docker" });

    await dashboard("editor", "listDockerContainers", { monitor_id: row.id, type_data: JSON.parse(row.type_data) });

    expect(listContainers).toHaveBeenLastCalledWith(
      expect.objectContaining({ tlsKey: "raw-docker-key", daemon: "docker.example.com:2376" }),
      5000,
    );
  });

  it("browses an unsaved connection as typed", async () => {
    await dashboard("editor", "listDockerContainers", { type_data: { ...DOCKER_TYPE_DATA, tlsKey: "new-key" } });

    expect(listContainers).toHaveBeenLastCalledWith(expect.objectContaining({ tlsKey: "new-key" }), 5000);
  });
});

describe("dashboard reads mask stored trigger secrets", () => {
  it("shows a member only the URL origin and masks header values", async () => {
    const triggers = await dashboard("member", "getTriggers", {});

    expect(leaked(triggers)).toEqual([]);
    expect(JSON.parse(triggers[0].trigger_meta)).toEqual({
      ...WEBHOOK_META,
      url: `https://hooks.example.com/${MASK}`,
      headers: [{ key: "Authorization", value: MASK }],
    });
  });

  it("keeps the stored URL and headers when an editor saves the masked trigger back", async () => {
    const [trigger] = await dashboard("editor", "getTriggers", {});

    await dashboard("editor", "createUpdateTrigger", { ...trigger, trigger_desc: "edited" });

    expect(await storedMeta()).toEqual(WEBHOOK_META);
  });

  it("keeps a stored header value when only the header name's case changes", async () => {
    const [trigger] = await dashboard("editor", "getTriggers", {});
    const meta = JSON.parse(trigger.trigger_meta);
    meta.headers = [{ key: "authorization", value: MASK }];

    await dashboard("editor", "createUpdateTrigger", { ...trigger, trigger_meta: JSON.stringify(meta) });

    expect((await storedMeta()).headers).toEqual([{ key: "authorization", value: "Bearer raw-trigger-token" }]);
    await knex("triggers")
      .where({ id: triggerId })
      .update({ trigger_meta: JSON.stringify(WEBHOOK_META) });
  });

  it("saves a new URL with new header values as given", async () => {
    const [trigger] = await dashboard("editor", "getTriggers", {});
    const meta = {
      ...JSON.parse(trigger.trigger_meta),
      url: "https://other.example.com/hook",
      headers: [{ key: "Authorization", value: "Bearer other" }],
    };

    await dashboard("editor", "createUpdateTrigger", { ...trigger, trigger_meta: JSON.stringify(meta) });

    expect(await storedMeta()).toEqual(meta);
    await knex("triggers")
      .where({ id: triggerId })
      .update({ trigger_meta: JSON.stringify(WEBHOOK_META) });
  });

  it("masks the triggers inside every alert config read", async () => {
    const created = await dashboard("editor", "createMonitorAlertConfig", {
      monitor_tags: ["secret-api"],
      trigger_ids: [triggerId],
      alert_for: "STATUS",
      alert_value: "DOWN",
      failure_threshold: 1,
      success_threshold: 1,
    });
    const reads = [
      created,
      await dashboard("member", "getMonitorAlertConfigById", { id: created.id }),
      await dashboard("member", "getMonitorAlertConfigsByMonitorTag", { monitor_tag: "secret-api" }),
      await dashboard("member", "getAlertConfigsPaginated", {}),
      await dashboard("editor", "updateMonitorAlertConfig", { id: created.id, alert_description: "edited" }),
    ];

    for (const read of reads) expect(leaked(read)).toEqual([]);
    expect(created.triggers).toHaveLength(1);
  });
});

describe("user and role changes need the permissions they touch", () => {
  const CUSTOM_ROLES = ["key_admin", "crew", "role_writer", "role_mover", "guests", "visitors"];
  const NEW_PASSWORD = { password: "NewPassw0rd", passwordPlain: "NewPassw0rd" };
  const OIDC_SETTINGS = JSON.stringify({
    enabled: true,
    issuer_url: "https://id.example.com",
    default_role_id: "admin",
  });

  const accessState = async () => ({
    users: await knex("users").select("id", "password_hash", "is_active").orderBy("id"),
    usersRoles: await knex("users_roles").select("users_id", "roles_id").orderBy(["users_id", "roles_id"]),
    roles: await knex("roles").select("id", "status").orderBy("id"),
    rolesPermissions: await knex("roles_permissions")
      .select("roles_id", "permissions_id")
      .orderBy(["roles_id", "permissions_id"]),
    oidcMappings: await knex("oidc_group_role_mappings").select("oidc_group", "role_id").orderBy("oidc_group"),
    siteData: await knex("site_data").select("key", "value").orderBy("key"),
    apiKeys: await knex("api_keys").select("id", "name", "status").orderBy("id"),
  });
  const passwordIsNew = async (id: number) =>
    VerifyPassword(NEW_PASSWORD.password, (await db.getUserPasswordHashById(id))!.password_hash);
  const siteValue = async (key: string) => (await db.getSiteDataByKey(key))?.value;
  const mappedRoles = async () =>
    Object.fromEntries((await db.getAllOidcGroupRoleMappings()).map((m) => [m.oidc_group, m.role_id]));
  const apiKeyStatuses = async () =>
    Object.fromEntries((await db.getAllApiKeys()).map((key) => [key.name, key.status]));

  beforeAll(async () => {
    await knex("roles_permissions").whereIn("roles_id", CUSTOM_ROLES).del();
    await knex("roles").whereIn("id", CUSTOM_ROLES).del();
    await knex("roles").insert([
      { id: "key_admin", role_name: "Key admin", readonly: 0, status: "INACTIVE" },
      { id: "crew", role_name: "Crew", readonly: 0, status: "ACTIVE" },
      { id: "role_writer", role_name: "Role writer", readonly: 0, status: "ACTIVE" },
      { id: "role_mover", role_name: "Role mover", readonly: 0, status: "ACTIVE" },
      { id: "guests", role_name: "Guests", readonly: 0, status: "ACTIVE" },
      { id: "visitors", role_name: "Visitors", readonly: 0, status: "ACTIVE" },
    ]);
    await knex("roles_permissions").insert([
      { roles_id: "key_admin", permissions_id: "api_keys.read" },
      { roles_id: "key_admin", permissions_id: "api_keys.delete" },
      { roles_id: "crew", permissions_id: "monitors.read" },
      { roles_id: "role_writer", permissions_id: "roles.write" },
      { roles_id: "role_mover", permissions_id: "roles.write" },
      { roles_id: "role_mover", permissions_id: "roles.assign_users" },
    ]);
    await signIn("role_writer", await addUser("role_writer", ["role_writer"]));
    await signIn("role_mover", await addUser("role_mover", ["role_mover"]));
    ids.keyholder = (await addUser("keyholder", ["member", "key_admin", "crew"])).id;
    ids.spare = (await addUser("spare", ["member"])).id;
    ids.guest = (await addUser("guest", ["guests"])).id;
    await addUser("pending_admin", ["admin"]);
    await addUser("pending_member", ["member"]);
    await knex("users").where("email", "like", "pending%").update({ password_hash: "" });
    await db.insertOrUpdateSiteData("colors", JSON.stringify({ UP: "#00ff00" }), "object");
    await knex("general_email_templates").insert({ template_id: "invite_user", template_subject: "Invitation" });
    await db.upsertOidcGroupRoleMapping({ oidc_group: "staff", role_id: "member" });
    mappingId = (await db.getAllOidcGroupRoleMappings())[0].id;
    await knex("api_keys").insert([
      { name: "active-key", hashed_key: "hash-1", masked_key: "mask", status: "ACTIVE" },
      { name: "inactive-key", hashed_key: "hash-2", masked_key: "mask", status: "INACTIVE" },
    ]);
    activeKeyId = (await knex("api_keys").where({ name: "active-key" }).first()).id;
    inactiveKeyId = (await knex("api_keys").where({ name: "inactive-key" }).first()).id;
  });

  it("seeds the editor role without api_keys.delete", async () => {
    const editorPermissions = (await db.getRolePermissions("editor")).map((p) => p.permissions_id);

    expect(editorPermissions).toContain("users.write");
    expect(editorPermissions).not.toContain("api_keys.delete");
  });

  const refused: [string, Session, string, () => Record<string, unknown>, string][] = [
    [
      "an editor adds admin to its own roles",
      "editor",
      "manualUpdate",
      () => ({ id: ids.editor, updateType: "role", role_ids: ["editor", "admin"] }),
      "api_keys.delete",
    ],
    [
      "an editor sets the owner's password",
      "editor",
      "manualUpdate",
      () => ({ id: ids.owner, updateType: "password", ...NEW_PASSWORD }),
      "owner",
    ],
    [
      "an editor sets a member's password",
      "editor",
      "manualUpdate",
      () => ({ id: ids.member, updateType: "password", ...NEW_PASSWORD }),
      "api_keys.delete",
    ],
    [
      "a second admin sets the owner's password",
      "admin",
      "manualUpdate",
      () => ({ id: ids.owner, updateType: "password", ...NEW_PASSWORD }),
      "owner",
    ],
    [
      "an editor adds itself to admin",
      "editor",
      "addUserToRole",
      () => ({ roleId: "admin", userId: ids.editor }),
      "api_keys.delete",
    ],
    [
      "an editor invites a user with admin",
      "editor",
      "createNewUser",
      () => ({ email: "invitee@example.com", name: "Invitee", role_ids: ["admin"] }),
      "api_keys.delete",
    ],
    [
      "an editor adds a permission it lacks to a custom role",
      "editor",
      "updateRolePermissions",
      () => ({ roleId: "crew", permissionIds: ["monitors.read", "api_keys.delete"] }),
      "api_keys.delete",
    ],
    [
      "an editor changes a custom role that holds a permission it lacks",
      "editor",
      "updateRolePermissions",
      () => ({ roleId: "key_admin", permissionIds: ["api_keys.read"] }),
      "api_keys.delete",
    ],
    [
      "an editor deletes a role and moves its users to admin",
      "editor",
      "deleteRole",
      () => ({ roleId: "crew", options: { action: "migrate", targetRoleId: "admin" } }),
      "api_keys.delete",
    ],
    [
      "an editor deletes a role that holds a permission it lacks",
      "editor",
      "deleteRole",
      () => ({ roleId: "key_admin", options: { action: "remove" } }),
      "api_keys.delete",
    ],
    [
      "a user without roles.assign_users deletes their own role and moves its users to admin",
      "role_writer",
      "deleteRole",
      () => ({ roleId: "role_writer", options: { action: "migrate", targetRoleId: "admin" } }),
      "roles.assign_users",
    ],
    [
      "a user without roles.assign_users deletes a role and moves its users to a role without permissions",
      "role_writer",
      "deleteRole",
      () => ({ roleId: "guests", options: { action: "migrate", targetRoleId: "visitors" } }),
      "roles.assign_users",
    ],
    [
      "an editor sets an inactive role that holds a permission it lacks back to active",
      "editor",
      "updateRole",
      () => ({ roleId: "key_admin", name: "Key admin", status: "ACTIVE" }),
      "api_keys.delete",
    ],
    [
      "an editor deactivates an admin",
      "editor",
      "manualUpdate",
      () => ({ id: ids.admin, updateType: "is_active", is_active: 0 }),
      "api_keys.delete",
    ],
    [
      "an editor removes an admin from the admin role",
      "editor",
      "removeUserFromRole",
      () => ({ roleId: "admin", userId: ids.admin }),
      "api_keys.delete",
    ],
    [
      "an editor replaces an admin's roles",
      "editor",
      "manualUpdate",
      () => ({ id: ids.admin, updateType: "role", role_ids: ["member"] }),
      "api_keys.delete",
    ],
    [
      "an editor deactivates a user whose inactive role holds a permission it lacks",
      "editor",
      "manualUpdate",
      () => ({ id: ids.keyholder, updateType: "is_active", is_active: 0 }),
      "api_keys.delete",
    ],
    [
      "an editor saves OIDC settings together with another setting",
      "editor",
      "storeSiteData",
      () => ({ siteName: "Changed", oidcSettings: OIDC_SETTINGS }),
      "api_keys.delete",
    ],
    [
      "an editor maps an OIDC group to a role",
      "editor",
      "upsertOidcGroupRoleMapping",
      () => ({ oidc_group: "everyone", role_id: "admin" }),
      "api_keys.delete",
    ],
    [
      "an editor deletes an OIDC group mapping",
      "editor",
      "deleteOidcGroupRoleMapping",
      () => ({ id: mappingId }),
      "api_keys.delete",
    ],
    [
      "an editor resends an invitation to an admin",
      "editor",
      "resendInvitation",
      () => ({ email: "pending_admin@example.com" }),
      "api_keys.delete",
    ],
    ["an editor creates an API key", "editor", "createNewApiKey", () => ({ name: "editor-key" }), "api_keys.delete"],
    [
      "an editor turns an API key back on",
      "editor",
      "updateApiKeyStatus",
      () => ({ id: inactiveKeyId, status: "ACTIVE" }),
      "api_keys.delete",
    ],
    [
      "an editor turns an API key back on with the status in a list",
      "editor",
      "updateApiKeyStatus",
      () => ({ id: inactiveKeyId, status: ["ACTIVE"] }),
      "api_keys.delete",
    ],
  ];

  it.each(refused)("refuses %s", async (_name, session, action, data, missing) => {
    const before = await accessState();

    const { status, body } = await post(session, action, data());

    expect(status, JSON.stringify(body)).toBe(403);
    expect(body.error).toContain(missing);
    expect(await accessState()).toEqual(before);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("keeps the owner active when an admin sends is_active as text", async () => {
    const before = await accessState();

    const { body } = await post("admin", "manualUpdate", { id: ids.owner, updateType: "is_active", is_active: "0" });

    expect(body.error).toBe("Owner account cannot be deactivated");
    expect(await accessState()).toEqual(before);
  });

  const allowed: [string, Session, string, () => Record<string, unknown>, () => Promise<unknown>, unknown][] = [
    [
      "the owner sets their own password",
      "owner",
      "manualUpdate",
      () => ({ id: ids.owner, updateType: "password", ...NEW_PASSWORD }),
      () => passwordIsNew(ids.owner),
      true,
    ],
    [
      "an admin sets an editor's password",
      "admin",
      "manualUpdate",
      () => ({ id: ids.editor, updateType: "password", ...NEW_PASSWORD }),
      () => passwordIsNew(ids.editor),
      true,
    ],
    [
      "an admin grants a role",
      "admin",
      "addUserToRole",
      () => ({ roleId: "editor", userId: ids.spare }),
      async () => (await db.getUserRoleIds(ids.spare)).sort(),
      ["editor", "member"],
    ],
    [
      "an admin replaces a user's roles",
      "admin",
      "manualUpdate",
      () => ({ id: ids.spare, updateType: "role", role_ids: ["member"] }),
      () => db.getUserRoleIds(ids.spare),
      ["member"],
    ],
    [
      "an editor grants a role whose permissions it holds",
      "editor",
      "manualUpdate",
      () => ({ id: ids.spare, updateType: "role", role_ids: ["member", "crew"] }),
      async () => (await db.getUserRoleIds(ids.spare)).sort(),
      ["crew", "member"],
    ],
    [
      "an admin saves OIDC settings",
      "admin",
      "storeSiteData",
      () => ({ oidcSettings: OIDC_SETTINGS }),
      async () => JSON.parse((await siteValue("oidcSettings"))!),
      JSON.parse(OIDC_SETTINGS),
    ],
    [
      "an admin maps an OIDC group to a role",
      "admin",
      "upsertOidcGroupRoleMapping",
      () => ({ oidc_group: "admins", role_id: "admin" }),
      mappedRoles,
      { staff: "member", admins: "admin" },
    ],
    [
      "an admin deletes an OIDC group mapping",
      "admin",
      "deleteOidcGroupRoleMapping",
      () => ({ id: mappingId }),
      mappedRoles,
      { admins: "admin" },
    ],
    [
      "an editor saves another site setting",
      "editor",
      "storeSiteData",
      () => ({ siteName: "Changed by an editor" }),
      () => siteValue("siteName"),
      "Changed by an editor",
    ],
    [
      "an editor turns an API key off",
      "editor",
      "updateApiKeyStatus",
      () => ({ id: activeKeyId, status: "INACTIVE" }),
      apiKeyStatuses,
      { "active-key": "INACTIVE", "inactive-key": "INACTIVE" },
    ],
    [
      "an admin turns an API key back on",
      "admin",
      "updateApiKeyStatus",
      () => ({ id: inactiveKeyId, status: "ACTIVE" }),
      apiKeyStatuses,
      { "active-key": "INACTIVE", "inactive-key": "ACTIVE" },
    ],
    [
      "an admin creates an API key",
      "admin",
      "createNewApiKey",
      () => ({ name: "admin-key" }),
      apiKeyStatuses,
      { "active-key": "INACTIVE", "inactive-key": "ACTIVE", "admin-key": "ACTIVE" },
    ],
  ];

  it.each(allowed)("allows %s", async (_name, session, action, data, read, expected) => {
    const before = await accessState();

    await dashboard(session, action, data());

    expect(await read()).toEqual(expected);
    expect(await accessState()).not.toEqual(before);
  });

  it("lets an editor resend an invitation to a user whose permissions it holds", async () => {
    await dashboard("editor", "resendInvitation", { email: "Pending_Member@Example.com" });

    expect(vi.mocked(sendEmail).mock.calls.map((call) => call[3])).toEqual([["pending_member@example.com"]]);
  });

  it("keeps a user's roles when saving the new ones fails", async () => {
    const before = await db.getUserRoleIds(ids.spare);

    const { status } = await post("admin", "manualUpdate", {
      id: ids.spare,
      updateType: "role",
      role_ids: ["guests", "guests"],
    });

    expect(status).toBe(500);
    expect(await db.getUserRoleIds(ids.spare)).toEqual(before);
  });

  it("accepts a status that the role already has", async () => {
    await dashboard("editor", "updateRole", { roleId: "key_admin", status: "INACTIVE" });

    expect(await db.getRoleById("key_admin")).toMatchObject({ status: "INACTIVE" });
  });

  it("keeps a role inactive when a rename read the role before it was deactivated", async () => {
    const stored = (await db.getRoleById("key_admin"))!;
    vi.spyOn(db, "getRoleById").mockResolvedValueOnce({ ...stored, status: "ACTIVE" });

    await dashboard("editor", "updateRole", { roleId: "key_admin", name: "Key holders", status: "ACTIVE" });

    expect(await db.getRoleById("key_admin")).toMatchObject({ role_name: "Key holders", status: "INACTIVE" });
  });

  it("moves a deleted role's users with roles.assign_users, and removes them from the role without it", async () => {
    await knex("users_roles").insert([
      { users_id: ids.spare, roles_id: "guests" },
      { users_id: ids.spare, roles_id: "visitors" },
    ]);
    const spareRoles = (await db.getUserRoleIds(ids.spare)).filter((role) => role !== "guests").sort();
    await dashboard("role_mover", "deleteRole", {
      roleId: "guests",
      options: { action: "migrate", targetRoleId: "visitors" },
    });
    expect(await db.getUserRoleIds(ids.guest)).toEqual(["visitors"]);
    expect((await db.getUserRoleIds(ids.spare)).sort()).toEqual(spareRoles);

    await dashboard("role_writer", "deleteRole", { roleId: "visitors", options: { action: "remove" } });
    expect(await db.getUserRoleIds(ids.guest)).toEqual([]);
    expect(await db.getRoleById("visitors")).toBeUndefined();
  });
});

describe("advanced dashboard changes", () => {
  const signInTemplates = ["forgot_password", "invite_user", "verify_email"];
  const subscriptionTemplates = ["subscription_account_code", "subscription_update", "maintenance_update"];
  beforeAll(async () => {
    for (const template_id of [...signInTemplates, ...subscriptionTemplates]) {
      await knex("general_email_templates")
        .insert({ template_id, template_subject: "Original" })
        .onConflict("template_id")
        .ignore();
    }
  });

  it("grants advanced.write to admins only by default", async () => {
    const roles = await knex("roles_permissions")
      .where({ permissions_id: "advanced.write" })
      .whereIn("roles_id", ["admin", "editor", "member"])
      .pluck("roles_id");
    expect(roles).toEqual(["admin"]);
  });

  it.each([
    ["siteURL", "https://status.example.com"],
    ["footerHTML", "<p>Status</p>"],
    ["nav", "[]"],
    ["announcement", JSON.stringify({ title: "Update", message: "News" })],
    ["analytics", "[]"],
    ...siteDataKeys.filter(({ key }) => key.startsWith("analytics.")).map(({ key }) => [key, "{}"]),
  ])("checks %s before writing any part of the request", async (key, value) => {
    const before = await db.getAllSiteData();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const response = await post("editor", "storeSiteData", { siteName: "New name", [key]: value });
      expect(response.status).toBe(403);
      expect(response.body.error).toContain("advanced.write");
      expect(await db.getAllSiteData()).toEqual(before);
      expect(warn).toHaveBeenCalledExactlyOnceWith(`Refused storeSiteData: caller ${ids.editor}, target "${key}"`);
    } finally {
      warn.mockRestore();
    }
    await dashboard("admin", "storeSiteData", { [key]: value });
    expect((await db.getSiteDataByKey(key))?.value).toBe(value);
  });

  it.each(signInTemplates)("limits %s to template writers with advanced.write", async (templateId) => {
    const before = await db.getEmailTemplateById(templateId);
    const data = {
      templateId,
      template_subject: "Updated",
      template_html_body: "<p>Welcome</p>",
      template_text_body: "Welcome",
    };
    const response = await post("editor", "updateGeneralEmailTemplate", data);
    expect(response.status).toBe(403);
    expect(response.body.error).toContain("advanced.write");
    expect(await db.getEmailTemplateById(templateId)).toEqual(before);
    await dashboard("admin", "updateGeneralEmailTemplate", data);
    expect((await db.getEmailTemplateById(templateId))?.template_subject).toBe("Updated");
  });

  it("adds advanced.write to a custom role without granting unrelated actions", async () => {
    const roleId = "advanced_settings";
    await knex("roles_permissions").where({ roles_id: roleId }).del();
    await knex("roles").where({ id: roleId }).del();
    await knex("roles").insert({ id: roleId, role_name: "Advanced settings", readonly: 0, status: "ACTIVE" });
    await signIn("advanced", await addUser("advanced", [roleId]));
    await dashboard("admin", "updateRolePermissions", { roleId, permissionIds: ["settings.write"] });
    await seedRoles(knex);
    const settings = { siteURL: "https://new.example.com" };
    expect((await post("advanced", "storeSiteData", settings)).status).toBe(403);
    await dashboard("admin", "updateRolePermissions", { roleId, permissionIds: ["settings.write", "advanced.write"] });
    await dashboard("advanced", "storeSiteData", settings);
    expect((await db.getSiteDataByKey("siteURL"))?.value).toBe(settings.siteURL);
    expect((await post("advanced", "storeSiteData", { oidcSettings: "{}" })).status).toBe(403);
    const data = { templateId: "verify_email", template_subject: "Verify account" };
    expect((await post("advanced", "updateGeneralEmailTemplate", data)).status).toBe(403);
    await dashboard("admin", "updateRolePermissions", {
      roleId,
      permissionIds: ["email_templates.write", "advanced.write"],
    });
    await dashboard("advanced", "updateGeneralEmailTemplate", data);
    expect((await db.getEmailTemplateById(data.templateId))?.template_subject).toBe(data.template_subject);
    expect((await post("advanced", "storeSiteData", settings)).status).toBe(403);
  });

  it.each(subscriptionTemplates)("keeps %s editable by editors", async (templateId) => {
    await dashboard("editor", "updateGeneralEmailTemplate", { templateId, template_subject: "Subscription news" });
    expect((await db.getEmailTemplateById(templateId))?.template_subject).toBe("Subscription news");
  });

  it("tests an OpenID Connect connection only for a user who can save the settings", async () => {
    const roleId = "settings_writer";
    await knex("roles").insert({ id: roleId, role_name: "Settings writer", readonly: 0, status: "ACTIVE" });
    await signIn("advanced", await addUser("settings-writer", [roleId]));
    await dashboard("admin", "updateRolePermissions", { roleId, permissionIds: ["settings.read", "settings.write"] });
    const data = { settings: { issuer_url: "https://idp.example.com", client_id: "kener", client_secret: "secret" } };
    discovery.mockClear();

    for (const session of ["editor", "advanced"] as const) {
      expect((await post(session, "testOidcConnection", data)).status, session).toBe(403);
    }
    expect(discovery).not.toHaveBeenCalled();

    expect(await dashboard("admin", "testOidcConnection", data)).toMatchObject({ success: true });
    expect(discovery).toHaveBeenCalledOnce();
  });

  it("keeps ordinary settings editable", async () => {
    const data = {
      siteName: "A new name",
      customCSS: "body { color: gray }",
      font: JSON.stringify({ family: "Noto Sans", cssSrc: "https://fonts.bunny.net/css?family=noto-sans" }),
    };
    await dashboard("editor", "storeSiteData", data);
    for (const [key, value] of Object.entries(data)) expect((await db.getSiteDataByKey(key))?.value).toBe(value);
    await dashboard("editor", "updateSubscriptionsConfig", { enable: true });
    expect(JSON.parse((await db.getSiteDataByKey("subscriptionsSettings"))!.value)).toEqual({ enable: true });
  });
});

describe("SQL monitors are saved only for PostgreSQL and MySQL", () => {
  const fields = { status: "INACTIVE", is_hidden: "NO", default_status: "UP", cron: "* * * * *", monitor_type: "SQL" };
  const typeData = (dbType: unknown) => ({ ...SQL_TYPE_DATA, dbType });
  const store = (data: Record<string, unknown>) => post("editor", "storeMonitorData", data);
  const clone = (sourceTag: string, newTag: string) =>
    post("editor", "cloneMonitor", { sourceTag, newTag, newName: newTag });
  const v4 = async (handler: unknown, body: Record<string, unknown>, tag?: string) => {
    const response: Response = await (handler as (event: unknown) => Promise<Response>)({
      request: new Request("http://localhost/api/v4/monitors", { method: "POST", body: JSON.stringify(body) }),
      locals: { monitor: tag && (await GetMonitorsParsed({ tag }))[0] },
    });
    return { status: response.status, body: await response.json() };
  };
  const rows = () => knex("monitors").orderBy("id");
  const rowOf = async (tag: string) => (await knex("monitors").where({ tag }).first()) as Record<string, unknown>;

  beforeEach(async () => {
    await knex("monitors").where("tag", "like", "sqltype-%").del();
    await knex("monitors").insert([
      { ...fields, tag: "sqltype-none", name: "None", monitor_type: "NONE", type_data: "{}" },
      { ...fields, tag: "sqltype-old", name: "Old", type_data: JSON.stringify(typeData("better-sqlite3")) },
    ]);
  });

  it.each([
    "better-sqlite3",
    "sqlite3",
    "mssql",
    "oracledb",
    "postgres",
    "mysql",
    "PG",
    null,
    undefined,
    ["pg"],
    { client: "better-sqlite3" },
  ])("returns 400 and saves nothing for dbType %j", async (dbType) => {
    const before = await rows();
    const type_data = typeData(dbType);
    const { id } = await rowOf("sqltype-none");

    const responses = {
      create: await store({ ...fields, tag: "sqltype-new", name: "New", type_data: JSON.stringify(type_data) }),
      update: await store({ ...fields, id, tag: "sqltype-none", name: "New", type_data: JSON.stringify(type_data) }),
      POST: await v4(v4Monitors.POST, { ...fields, tag: "sqltype-new", name: "New", type_data }),
      PATCH: await v4(v4Monitor.PATCH, { monitor_type: "SQL", type_data }, "sqltype-none"),
    };

    for (const [path, { status, body }] of Object.entries(responses)) {
      expect(status, `${path}: ${JSON.stringify(body)}`).toBe(400);
    }
    expect(responses.create.body.error).toBe(SQL_DB_TYPE_RULE);
    expect(await rows()).toEqual(before);
  });

  // A dashboard page sends the masked row from getMonitors back; Danger Zone leaves type_data out.
  const read = async (tag: string) => (await dashboard("editor", "getMonitors", { tag }))[0];

  it.each(["better-sqlite3", "postgres", undefined, null, ["pg"], { client: "better-sqlite3" }])(
    "pauses, hides and renames a monitor stored with dbType %j, which still does not run",
    async (dbType) => {
      await knex("monitors")
        .where({ tag: "sqltype-old" })
        .update({ status: "ACTIVE", type_data: JSON.stringify(typeData(dbType)) });
      const { id, type_data: stored } = await rowOf("sqltype-old");
      const patch = (body: Record<string, unknown>) => v4(v4Monitor.PATCH, body, "sqltype-old");

      const saves: [string, () => Promise<{ status: number; body: unknown }>, Record<string, unknown>][] = [
        ["rename", async () => store({ ...(await read("sqltype-old")), name: "Renamed" }), { name: "Renamed" }],
        ["hide", async () => store({ ...(await read("sqltype-old")), is_hidden: "YES" }), { is_hidden: "YES" }],
        [
          "pause without type_data",
          async () => store({ ...(await read("sqltype-old")), type_data: undefined, status: "INACTIVE" }),
          { status: "INACTIVE" },
        ],
        [
          "no monitor_type",
          async () => store({ ...(await read("sqltype-old")), monitor_type: undefined, name: "Again" }),
          { name: "Again", monitor_type: "SQL" },
        ],
        ["PATCH resume", () => patch({ status: "ACTIVE" }), { status: "ACTIVE" }],
        ["PATCH rename", () => patch({ name: "Patched" }), { name: "Patched" }],
        [
          "PATCH masked type_data",
          async () => patch({ status: "INACTIVE", type_data: JSON.parse((await read("sqltype-old")).type_data) }),
          { status: "INACTIVE" },
        ],
      ];
      for (const [name, save, changed] of saves) {
        const { status, body } = await save();
        expect(status, `${name}: ${JSON.stringify(body)}`).toBe(200);
        expect(await rowOf("sqltype-old"), name).toMatchObject({ ...changed, type_data: stored });
      }

      expect(await dashboard("editor", "testMonitor", { monitor_id: id })).toMatchObject({
        status: "DOWN",
        error_message: SQL_DB_TYPE_RULE,
      });
    },
  );

  it("returns 400 and saves nothing when a save brings in a refused type", async () => {
    const type_data = JSON.stringify(typeData("better-sqlite3"));
    await knex("monitors").where({ tag: "sqltype-none" }).update({ type_data });
    const before = await rows();
    const old = await rowOf("sqltype-old");
    const none = await rowOf("sqltype-none");

    const responses = {
      clone: await clone("sqltype-old", "sqltype-copy"),
      "copy without id": await store({ ...old, id: undefined, tag: "sqltype-copy", name: "Copy" }),
      "another refused type": await store({ ...old, type_data: JSON.stringify(typeData("sqlite3")) }),
      "no dbType": await store({ ...old, type_data: JSON.stringify(typeData(undefined)) }),
      "PATCH another refused type": await v4(v4Monitor.PATCH, { type_data: { dbType: "sqlite3" } }, "sqltype-old"),
      "NONE becomes SQL": await store({ ...none, monitor_type: "SQL" }),
      "NONE becomes SQL without type_data": await store({ ...none, monitor_type: "SQL", type_data: undefined }),
      "PATCH NONE becomes SQL": await v4(v4Monitor.PATCH, { monitor_type: "SQL" }, "sqltype-none"),
    };

    for (const [path, { status, body }] of Object.entries(responses)) {
      expect(status, `${path}: ${JSON.stringify(body)}`).toBe(400);
    }
    expect(await rows()).toEqual(before);
  });

  it("saves a supported type over a refused one", async () => {
    const old = await rowOf("sqltype-old");

    expect((await store({ ...old, type_data: JSON.stringify(typeData("pg")) })).status).toBe(200);

    expect(await storedTypeData("sqltype-old")).toEqual(typeData("pg"));
  });

  it.each(["pg", "mysql2"])("saves dbType %s on every path", async (dbType) => {
    const type_data = typeData(dbType);

    const created = await store({ ...fields, tag: "sqltype-ui", name: "UI", type_data: JSON.stringify(type_data) });
    expect(created.status).toBe(200);
    expect((await clone("sqltype-ui", "sqltype-copy")).status).toBe(200);
    expect((await v4(v4Monitors.POST, { ...fields, tag: "sqltype-api", name: "API", type_data })).status).toBe(201);
    const patched = await v4(v4Monitor.PATCH, { monitor_type: "SQL", type_data }, "sqltype-none");
    expect(patched.status).toBe(200);

    for (const tag of ["sqltype-ui", "sqltype-copy", "sqltype-api", "sqltype-none"]) {
      expect(await storedTypeData(tag), tag).toEqual(type_data);
    }
  });
});

describe("maintenance updates", () => {
  it("lets a member, who has only maintenances.read, list updates but not add, edit, or delete them", async () => {
    const maintenance = await db.createMaintenance({
      title: "Patch window",
      start_date_time: 1700000000,
      rrule: "FREQ=MINUTELY;COUNT=1",
      duration_seconds: 3600,
    });
    const window = { maintenance_id: maintenance.id, start_date_time: 1700000000, end_date_time: 1700003600 };
    const { id: event_id } = await db.createMaintenanceEvent(window);
    const { id } = await db.insertMaintenanceUpdate(event_id, "Still working", 1700000060);

    expect(await dashboard("member", "getMaintenanceUpdates", { maintenance_id: maintenance.id })).toMatchObject([
      { id, event_id, message: "Still working", posted_at: 1700000060 },
    ]);
    for (const [action, data] of [
      ["addMaintenanceUpdate", { event_id, message: "New" }],
      ["updateMaintenanceUpdate", { event_id, id, message: "Changed" }],
      ["deleteMaintenanceUpdate", { event_id, id }],
    ] as const) {
      expect((await post("member", action, data)).status, action).toBe(403);
    }
    expect(await db.getMaintenanceUpdatesByEventIds([event_id])).toMatchObject([{ id, message: "Still working" }]);

    await dashboard("editor", "updateMaintenanceUpdate", { event_id, id, message: "Changed" });
    expect(await db.getMaintenanceUpdate(event_id, id)).toMatchObject({ message: "Changed" });
    await dashboard("editor", "deleteMaintenanceUpdate", { event_id, id });
    expect(await db.getMaintenanceUpdatesByEventIds([event_id])).toEqual([]);
  });
});

describe("alert actions check the incident and trigger permissions", () => {
  const FORBIDDEN = { error: "You do not have permission to perform this action" };
  const ROLES = {
    alert_writer: ["alerts.read", "alerts.write"],
    alert_incident: ["alerts.read", "alerts.write", "incidents.write"],
    alert_trigger: ["alerts.read", "alerts.write", "triggers.read"],
  } as const;
  const ALERT = {
    monitor_tags: ["secret-api"],
    alert_for: "STATUS",
    alert_value: "DOWN",
    failure_threshold: 1,
    success_threshold: 1,
  };
  let configId: number;

  beforeAll(async () => {
    for (const [role, permissions] of Object.entries(ROLES) as [keyof typeof ROLES, readonly string[]][]) {
      await knex("roles").insert({ id: role, role_name: role, readonly: 0, status: "ACTIVE" });
      await knex("roles_permissions").insert(permissions.map((permissions_id) => ({ roles_id: role, permissions_id })));
      await signIn(role, await addUser(role, [role]));
    }
    configId = (await dashboard("owner", "createMonitorAlertConfig", { ...ALERT, trigger_ids: [triggerId] })).id;
  });

  /** An incident with one monitor and one comment, so that a delete has linked rows to remove. */
  async function newIncident(): Promise<number> {
    const start_date_time = 1700000000;
    const { incident_id } = await dashboard("owner", "createIncident", { title: "Outage", start_date_time });
    await dashboard("owner", "addMonitor", { incident_id, monitor_tag: "secret-api", monitor_impact: "DOWN" });
    await dashboard("owner", "addComment", {
      incident_id,
      comment: "Looking",
      state: "INVESTIGATING",
      commented_at: start_date_time,
    });
    return incident_id;
  }

  async function newAlert(incident_id: number): Promise<number> {
    await knex("monitor_alerts_v2").insert({
      config_id: configId,
      monitor_tag: "secret-api",
      incident_id,
      alert_status: "RESOLVED",
    });
    return Number((await knex("monitor_alerts_v2").max("id as id").first())!.id);
  }

  const rowsOf = async (incidentId: number) => [
    (await knex("incidents").where({ id: incidentId })).length,
    (await knex("incident_monitors").where({ incident_id: incidentId })).length,
    (await knex("incident_comments").where({ incident_id: incidentId })).length,
  ];
  const alertRow = (id: number) => knex("monitor_alerts_v2").where({ id }).first();

  it("deletes the alert's own incident and its linked rows, not the incident in the request", async () => {
    const [own, other] = [await newIncident(), await newIncident()];
    const id = await newAlert(own);

    await dashboard("alert_incident", "deleteMonitorAlertV2", { id, deleteIncident: true, incident_id: other });

    expect(await alertRow(id)).toBeUndefined();
    expect(await rowsOf(own)).toEqual([0, 0, 0]);
    expect(await rowsOf(other)).toEqual([1, 1, 1]);
  });

  it("deletes the alert whose incident it deletes when the database reads the id loosely", async () => {
    const own = await newIncident();
    const id = await newAlert(own);
    // MySQL finds alert 41 for the id "41abc". This does the same on every engine.
    const getAlert = db.getMonitorAlertV2ById;
    const lookup = vi
      .spyOn(db, "getMonitorAlertV2ById")
      .mockImplementation((value) => getAlert(parseInt(String(value))));

    const { status } = await post("alert_incident", "deleteMonitorAlertV2", { id: `${id}abc`, deleteIncident: true });
    lookup.mockRestore();

    expect(status).toBe(200);
    expect(await rowsOf(own)).toEqual([0, 0, 0]);
    expect(await alertRow(id)).toBeUndefined();
  });

  it("deletes no incident for an alert that does not exist", async () => {
    const other = await newIncident();

    const { status } = await post("alert_incident", "deleteMonitorAlertV2", {
      id: 999999,
      deleteIncident: true,
      incident_id: other,
    });

    expect(status).toBe(500);
    expect(await rowsOf(other)).toEqual([1, 1, 1]);
  });

  it("needs incidents.write to delete the incident too, and deletes nothing without it", async () => {
    const own = await newIncident();
    const id = await newAlert(own);

    expect(await post("alert_writer", "deleteMonitorAlertV2", { id, deleteIncident: true, incident_id: own })).toEqual({
      status: 403,
      body: FORBIDDEN,
    });
    expect(await alertRow(id)).toBeDefined();
    expect(await rowsOf(own)).toEqual([1, 1, 1]);

    // alerts.write alone still deletes the alert
    await dashboard("alert_writer", "deleteMonitorAlertV2", { id, deleteIncident: false });
    expect(await alertRow(id)).toBeUndefined();
    expect(await rowsOf(own)).toEqual([1, 1, 1]);
  });

  it("keeps the other alerts of a shared incident and unlinks them", async () => {
    const shared = await newIncident();
    const [first, second] = [await newAlert(shared), await newAlert(shared)];

    await dashboard("alert_incident", "deleteMonitorAlertV2", { id: first, deleteIncident: true });

    expect(await rowsOf(shared)).toEqual([0, 0, 0]);
    expect(await alertRow(first)).toBeUndefined();
    expect((await alertRow(second)).incident_id).toBeNull();
  });

  it("deletes the alert when its incident is already gone", async () => {
    const [gone, other] = [await newIncident(), await newIncident()];
    const id = await newAlert(gone);
    await knex("incidents").where({ id: gone }).del();

    await dashboard("alert_incident", "deleteMonitorAlertV2", { id, deleteIncident: true, incident_id: other });

    expect(await alertRow(id)).toBeUndefined();
    expect(await rowsOf(other)).toEqual([1, 1, 1]);
  });

  it("gives a caller without triggers.read only the id and name of each trigger", async () => {
    const reads = async (session: Session) => {
      const { id } = await dashboard("owner", "createMonitorAlertConfig", { ...ALERT, trigger_ids: [triggerId] });
      const byTag = await dashboard(session, "getMonitorAlertConfigsByMonitorTag", { monitor_tag: "secret-api" });
      const { configs } = await dashboard(session, "getAlertConfigsPaginated", { limit: 100 });
      return {
        update: await dashboard(session, "updateMonitorAlertConfig", { id, trigger_ids: [triggerId] }),
        get: await dashboard(session, "getMonitorAlertConfig", { id }),
        getById: await dashboard(session, "getMonitorAlertConfigById", { id }),
        byTag: byTag.find((c: { id: number }) => c.id === id),
        paginated: configs.find((c: { id: number }) => c.id === id),
      };
    };

    for (const [action, config] of Object.entries(await reads("alert_writer"))) {
      expect(config.triggers, action).toEqual([{ id: triggerId, name: "hook" }]);
    }
    for (const [action, config] of Object.entries(await reads("alert_trigger"))) {
      expect(config.triggers[0], action).toMatchObject({ id: triggerId, name: "hook", trigger_type: "webhook" });
      expect(leaked(config), action).toEqual([]);
    }
  });

  describe("linking a trigger", () => {
    const REFUSED = {
      status: 403,
      body: { error: "You do not have permission to link another trigger to an alert. It needs triggers.read." },
    };
    let otherId: number;

    beforeAll(async () => {
      await knex("triggers").insert({ name: "other", trigger_type: "webhook", trigger_status: "ACTIVE" });
      otherId = (await knex("triggers").where({ name: "other" }).first("id")).id;
    });

    const stored = async () => [
      await knex("monitor_alerts_config").orderBy("id"),
      await knex("monitor_alerts_config_monitors").orderBy(["monitor_alerts_id", "monitor_tag"]),
      await knex("monitor_alerts_config_triggers").orderBy(["monitor_alerts_id", "trigger_id"]),
    ];
    const linked = async (id: number) =>
      (await knex("monitor_alerts_config_triggers").where({ monitor_alerts_id: id })).map((r) => r.trigger_id);
    const newConfig = async () =>
      (await dashboard("owner", "createMonitorAlertConfig", { ...ALERT, trigger_ids: [triggerId] })).id as number;

    it("refuses a create with a trigger without triggers.read", async () => {
      const before = await stored();

      expect(await post("alert_writer", "createMonitorAlertConfig", { ...ALERT, trigger_ids: [triggerId] })).toEqual(
        REFUSED,
      );
      expect(await stored()).toEqual(before);
    });

    it.each([
      ["another trigger", () => [otherId]],
      ["a linked and another trigger", () => [triggerId, otherId]],
      ["the linked id as text", () => [String(triggerId)]],
      ["an unknown id", () => [999999]],
      ["a value that is not a list", () => String(triggerId)],
    ])("refuses an update with %s without triggers.read", async (_, trigger_ids) => {
      const id = await newConfig();
      const before = await stored();

      const data = { id, severity: "CRITICAL", trigger_ids: trigger_ids() };
      expect(await post("alert_writer", "updateMonitorAlertConfig", data)).toEqual(REFUSED);
      expect(await stored()).toEqual(before);
    });

    it("keeps and removes a linked trigger without triggers.read", async () => {
      const id = await newConfig();
      const save = (data: object) => dashboard("alert_writer", "updateMonitorAlertConfig", { id, ...data });

      await save({ severity: "CRITICAL" });
      expect(await linked(id)).toEqual([triggerId]);
      await save({ trigger_ids: [triggerId] });
      expect(await linked(id)).toEqual([triggerId]);
      await save({ trigger_ids: [] });
      expect(await linked(id)).toEqual([]);
      await dashboard("alert_writer", "createMonitorAlertConfig", { ...ALERT, trigger_ids: [] });
    });

    it("links any trigger with triggers.read", async () => {
      const { id } = await dashboard("alert_trigger", "createMonitorAlertConfig", {
        ...ALERT,
        trigger_ids: [triggerId],
      });
      await dashboard("alert_trigger", "updateMonitorAlertConfig", { id, trigger_ids: [otherId] });

      expect(await linked(id)).toEqual([otherId]);
    });
  });
});

describe("testMonitor value display", () => {
  const test = async (tag: string, monitor_type: string) => {
    await knex("monitors").insert({
      tag,
      name: tag,
      status: "INACTIVE",
      monitor_type,
      // A refused dbType fails the check without a network call
      type_data: JSON.stringify({ ...SQL_TYPE_DATA, dbType: "better-sqlite3" }),
      monitor_settings_json: JSON.stringify({ value_display: { unit: "rows" } }),
    });
    const { id } = await knex("monitors").where({ tag }).first("id");
    return dashboard("editor", "testMonitor", { monitor_id: id });
  };

  it("sends the display of the saved configuration with the result", async () => {
    expect(await test("display-sql", "SQL")).toMatchObject({ status: "DOWN", display: { unit: "rows" } });
  });

  it("keeps a null result for a type that runs no check", async () => {
    expect(await test("display-unknown", "UNKNOWN")).toBeNull();
  });

  it("tests an unsaved monitor configuration without a monitor_id", async () => {
    const result = await dashboard("editor", "testMonitor", {
      tag: "unsaved-sql",
      monitor_type: "SQL",
      // A refused dbType fails the check without a network call
      type_data: { ...SQL_TYPE_DATA, dbType: "better-sqlite3" },
      monitor_settings_json: JSON.stringify({ value_display: { unit: "ms" } }),
    });
    expect(result).toMatchObject({ status: "DOWN", display: { unit: "ms" } });
  });

  it("refuses to test an unsaved monitor with type NONE", async () => {
    const { status, body } = await post("editor", "testMonitor", {
      monitor_type: "NONE",
      type_data: {},
    });
    expect(status).toBe(500);
    expect(body.error).toBe("Tests can't be run on monitor type NONE");
  });

  it("rejects invalid JSON and non-object type_data for unsaved monitors", async () => {
    for (const bad of ["{not-json", "hello"]) {
      const res = await post("editor", "testMonitor", {
        monitor_type: "API",
        type_data: bad,
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Invalid type_data JSON");
    }

    for (const value of [null, "null", "[]", 123, '"hello"']) {
      const res = await post("editor", "testMonitor", {
        monitor_type: "API",
        type_data: value,
      });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe("type_data must be a JSON object");
    }
  });

  it("rejects invalid proxy scheme for unsaved API and Prometheus monitors", async () => {
    for (const monitor_type of ["API", "PROMETHEUS"]) {
      const { status, body } = await post("editor", "testMonitor", {
        monitor_type,
        type_data: { url: "https://example.com", proxy: "ftp://proxy.example.com:2121" },
      });
      expect(status).toBe(400);
      expect(body.error).toBe("Proxy URL must be a valid http:// or https:// URL");
    }
  });

  it("refuses a proxy on an unsaved monitor of any type, as a save does", async () => {
    const draft = {
      monitor_type: "SQL",
      type_data: { ...SQL_TYPE_DATA, dbType: "better-sqlite3", proxy: "ftp://proxy.example.com:2121" },
    };
    const rule = "Proxy URL must be a valid http:// or https:// URL";
    const saved = await post("editor", "storeMonitorData", {
      tag: "draft-proxy",
      name: "Draft proxy",
      ...draft,
      type_data: JSON.stringify(draft.type_data),
    });
    expect(saved.body.error).toBe(rule);
    const tested = await post("editor", "testMonitor", draft);
    expect(tested.status).toBe(400);
    expect(tested.body.error).toBe(rule);
  });

  it("refuses a masked URL on an unsaved monitor, as a save does", async () => {
    const { status, body } = await post("editor", "testMonitor", {
      monitor_type: "API",
      type_data: { url: `http://127.0.0.1:1/${MASK}`, method: "GET" },
    });
    expect(status).toBe(400);
    expect(body.error).toContain("url");
  });

  it("does not read a saved monitor by the tag of an unsaved one", async () => {
    await knex("monitors").insert({ tag: "other-mon", name: "Other", status: "ACTIVE", monitor_type: "NONE" });
    await knex("monitoring_data").insert({
      monitor_tag: "other-mon",
      timestamp: 60,
      status: "DOWN",
      latency: 5,
      type: "MANUAL",
    });
    // A type without a check of its own reads the last status of its tag
    const result = await dashboard("editor", "testMonitor", {
      tag: "other-mon",
      monitor_type: "UNKNOWN",
      type_data: { overrideWithLastKnownStatus: true },
    });
    expect(result).toBeNull();
  });

  it("refuses to test a monitor_id that does not exist", async () => {
    const { status, body } = await post("editor", "testMonitor", { monitor_id: 999999 });
    expect(status).toBe(500);
    expect(body.error).toBe("Monitor not found");
  });

  it("rejects testing an unsaved HEARTBEAT monitor", async () => {
    const { status, body } = await post("editor", "testMonitor", {
      monitor_type: "HEARTBEAT",
      type_data: { degradedRemainingMinutes: 1, downRemainingMinutes: 2 },
    });
    expect(status).toBe(400);
    expect(body.error).toBe("Save the heartbeat monitor before testing it");
  });
});

describe("testTrigger", () => {
  it("reports a webhook whose answer lacks the expected text", async () => {
    await seedSiteData(knex);
    const trigger_meta = JSON.stringify({ ...WEBHOOK_META, webhook_response_contains: '"100"' });
    await knex("triggers").insert({ name: "sms", trigger_type: "webhook", trigger_status: "ACTIVE", trigger_meta });
    const { id } = await knex("triggers").where({ name: "sms" }).first("id");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => new Response('"900"'));

    try {
      const { error } = await dashboard("editor", "testTrigger", { trigger_id: id });
      expect(error).toContain('does not contain: "100". Response: "900"');
    } finally {
      vi.unstubAllGlobals();
      log.mockRestore();
    }
  });
});
