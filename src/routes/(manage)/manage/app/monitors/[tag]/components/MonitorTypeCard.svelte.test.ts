import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import type { MonitorRecord } from "$lib/server/types/db.js";
import type { DockerConnectionDefaults } from "$lib/types/docker.js";
// svelte-codemirror-editor CSS fails to load under the tailwind vite plugin in browser tests
vi.mock("svelte-codemirror-editor", () => ({ default: () => {} }));
import MonitorTypeCard from "./MonitorTypeCard.svelte";

async function heartbeatCard(saved: Record<string, unknown> = {}) {
  const typeData = $state({
    degradedRemainingMinutes: 5,
    downRemainingMinutes: 10,
    secretString: "my-alertmanager-hb-01",
    ...saved,
  });
  const screen = await render(MonitorTypeCard, {
    monitor: { id: 1, tag: "hb-mon", monitor_type: "HEARTBEAT" } as MonitorRecord,
    typeData,
    availableMonitors: [],
    dockerDefaults: {} as DockerConnectionDefaults,
  });
  const field = (id: string) => screen.container.querySelector<HTMLInputElement>(id)!;
  const save = screen.getByRole("button", { name: "Save Monitor Type Settings" });
  return { screen, save, degraded: field("#hb-degraded"), down: field("#hb-down") };
}

async function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("heartbeat Save button", () => {
  it("compares typed minutes as numbers", async () => {
    const { save, degraded, down } = await heartbeatCard();

    await type(degraded, "5");
    await type(down, "10");
    await expect.element(save).toBeEnabled();

    await type(degraded, "10");
    await type(down, "9");
    await expect.element(save).toBeDisabled();
  });

  it.each([
    ["0", "10"],
    ["", "10"],
    ["abc", "10"],
    ["5", "5"],
  ])("is disabled for DEGRADED %j and DOWN %j", async (degradedValue, downValue) => {
    const { save, degraded, down } = await heartbeatCard();
    await expect.element(save).toBeEnabled();

    await type(degraded, degradedValue);
    await type(down, downValue);

    await expect.element(save).toBeDisabled();
  });

  it("checks only the DOWN minutes when DEGRADED is skipped", async () => {
    const { save, down } = await heartbeatCard({ disableDegraded: true, degradedRemainingMinutes: "abc" });

    for (const value of ["10", "1"]) {
      await type(down, value);
      await expect.element(save).toBeEnabled();
    }
    for (const value of ["0", "", "abc", "Infinity"]) {
      await type(down, value);
      await expect.element(save).toBeDisabled();
    }
  });

  it("rejects a DOWN value of 1e309 when DEGRADED is not skipped", async () => {
    const { save, degraded, down } = await heartbeatCard();

    await type(degraded, "50");
    await type(down, "1e309");

    await expect.element(save).toBeDisabled();
  });

  it('keeps the two-threshold rule when disableDegraded is the string "false"', async () => {
    const { save } = await heartbeatCard({ disableDegraded: "false", downRemainingMinutes: 3 });

    await expect.element(save).toBeDisabled();
  });

  it("still rejects a changed secret that breaks the rule when DEGRADED is skipped", async () => {
    const { screen, save } = await heartbeatCard({ disableDegraded: true });

    await screen.getByLabelText("Heartbeat secret").fill("ab");

    await expect.element(save).toBeDisabled();
  });
});

describe("masked URL Save button", () => {
  it.each([
    ["API", "#api-url", { timeout: 10000 }],
    ["PROMETHEUS", "#prom-url", { query: "up" }],
  ] as const)("saves a %s monitor whose stored URL shows only the mask", async (monitor_type, id, rest) => {
    const typeData = $state({ url: "********", ...rest });
    const screen = await render(MonitorTypeCard, {
      monitor: { id: 1, tag: "url-mon", monitor_type } as MonitorRecord,
      typeData,
      availableMonitors: [],
      dockerDefaults: {} as DockerConnectionDefaults,
    });
    const save = screen.getByRole("button", { name: "Save Monitor Type Settings" });

    await expect.element(save).toBeEnabled();
    await type(screen.container.querySelector<HTMLInputElement>(id)!, "not a url");
    await expect.element(save).toBeDisabled();
  });
});

describe("SQL database type", () => {
  const sqlCard = async (dbType: string) => {
    const typeData = $state({ dbType, connectionString: "********", query: "SELECT 1", timeout: 5000 });
    const screen = await render(MonitorTypeCard, {
      monitor: { id: 1, tag: "sql-mon", monitor_type: "SQL" } as MonitorRecord,
      typeData,
      availableMonitors: [],
      dockerDefaults: {} as DockerConnectionDefaults,
    });
    const trigger = screen.container.querySelector<HTMLElement>("#sql-dbtype")!;
    const save = screen.getByRole("button", { name: "Save Monitor Type Settings" });
    return { screen, typeData, trigger, save };
  };

  it("saves a connection string that is changed to a reference", async () => {
    const { screen, save } = await sqlCard("pg");
    const input = screen.container.querySelector<HTMLInputElement>("#sql-connection")!;

    await type(input, "not a connection string");
    await expect.element(save).toBeDisabled();
    await type(input, "$DATABASE_URL");
    await expect.element(save).toBeEnabled();
  });

  it("names a saved type that Kener does not support, and saves after a supported one is selected", async () => {
    const { screen, typeData, trigger, save } = await sqlCard("mssql");

    expect(trigger.textContent).toContain("mssql (not supported)");
    await expect.element(screen.getByText("Kener cannot check this database type.")).toBeVisible();
    await expect.element(save).toBeDisabled();

    await screen.getByLabelText("Database Type").click();
    await expect.element(screen.getByRole("option", { name: "PostgreSQL" })).toBeVisible();
    expect(
      screen
        .getByRole("option")
        .elements()
        .map((option) => option.textContent?.trim()),
    ).toEqual(["PostgreSQL", "MySQL"]);
    await screen.getByRole("option", { name: "PostgreSQL" }).click();

    expect(typeData.dbType).toBe("pg");
    expect(trigger.textContent).toContain("PostgreSQL");
    await expect.element(save).toBeEnabled();
  });

  it.each([
    ["pg", "PostgreSQL"],
    ["mysql2", "MySQL"],
  ])("shows %s as %s and lets it be saved", async (dbType, label) => {
    const { screen, trigger, save } = await sqlCard(dbType);

    expect(trigger.textContent?.trim()).toBe(label);
    await expect.element(screen.getByText(`Connection String for ${label}`)).toBeVisible();
    await expect.element(save).toBeEnabled();
  });
});

describe("new monitor", () => {
  afterEach(() => vi.unstubAllGlobals());

  const card = async (monitor_type: string, id = 0) => {
    const typeData = $state({});
    return render(MonitorTypeCard, {
      monitor: { id, tag: "", monitor_type } as MonitorRecord,
      typeData,
      availableMonitors: [],
      dockerDefaults: { connectionType: "socket", daemon: "/var/run/docker.sock" } as DockerConnectionDefaults,
    });
  };

  it("has no Save button, and says where the create button is", async () => {
    const screen = await card("DOCKER");
    await expect.element(screen.getByText("click Create Monitor in General Settings")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save Monitor Type Settings" }).elements()).toHaveLength(0);
  });

  it("cannot test a heartbeat monitor before it is created", async () => {
    const screen = await card("HEARTBEAT");
    await expect.element(screen.getByRole("button", { name: "Test Monitor" })).toBeDisabled();
    await expect.element(screen.getByText("You can test a heartbeat monitor after you create it.")).toBeVisible();
  });

  it("tests the form values, without a tag", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ status: "UP", latency: 3 }));
    vi.stubGlobal("fetch", fetch);
    const screen = await card("DOCKER");
    await screen.getByRole("button", { name: "Test Monitor" }).click();
    await expect.element(screen.getByRole("dialog").getByText("UP")).toBeVisible();
    const { data } = JSON.parse(String(fetch.mock.calls[0][1].body));
    expect(data).toMatchObject({ monitor_type: "DOCKER", type_data: { checkType: "container" } });
    expect(data).not.toHaveProperty("tag");
    expect(data).not.toHaveProperty("monitor_id");
  });

  it.each([
    [{ error: "Monitor not found" }, 500, "Monitor not found"],
    [null, 200, "Failed to test monitor"],
    [{ message: "Internal Error" }, 500, "Failed to test monitor"],
  ])("shows the reason when the answer is %j", async (answer, status, text) => {
    vi.stubGlobal("fetch", async () => Response.json(answer, { status }));
    const screen = await card("API", 1);
    await screen.getByRole("button", { name: "Test Monitor" }).click();
    await expect.element(screen.getByRole("dialog").getByText(text)).toBeVisible();
  });
});
