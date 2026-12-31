import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import type { MonitorRecord } from "$lib/server/types/db.js";
import GeneralSettingsCard from "./GeneralSettingsCard.svelte";

const docker = {
  connectionType: "socket",
  daemon: "/var/run/docker.sock",
  checkType: "container",
  containerName: "",
  timeout: 10000,
};

const card = async (monitor_type: string, typeData: Record<string, unknown>, isNew = true) => {
  const screen = await render(GeneralSettingsCard, {
    monitor: { id: isNew ? 0 : 1, tag: "m", name: "M", monitor_type } as MonitorRecord,
    typeData,
    isNew,
  });
  return { screen, button: screen.getByRole("button", { name: /Create Monitor|Save General Settings/ }) };
};

describe("Create Monitor", () => {
  it("is disabled, with the reason, while the type settings are incomplete", async () => {
    const { screen, button } = await card("DOCKER", docker);
    await expect.element(button).toBeDisabled();
    await expect
      .element(button)
      .toHaveAccessibleDescription("To create this monitor, complete the Docker Container settings in Configuration.");
    await expect.element(screen.getByText("complete the Docker Container settings")).toBeVisible();
  });

  it.each([
    ["DOCKER", { ...docker, containerName: "web" }],
    // The type that the form starts with, which no one opened Configuration to choose
    ["", {}],
    ["NONE", {}],
    // What a check accepts: a reference to a server variable, and a record name with an underscore
    ["API", { url: "$HEALTH_URL/live", timeout: 10000 }],
    ["PROMETHEUS", { url: "$PROM_URL", query: "up" }],
    ["DNS", { host: "_dmarc.example.com", lookupRecord: "TXT", values: ["v=DMARC1"] }],
  ])("is enabled for type %j with valid settings", async (monitor_type, typeData) => {
    const { button } = await card(monitor_type, typeData);
    await expect.element(button).toBeEnabled();
  });

  // If the variable is not set, the database driver reads the reference as a file name and connects to its default
  it("is disabled for a connection string that is only a reference", async () => {
    const typeData = { dbType: "pg", connectionString: "$DATABASE_URL", query: "SELECT 1", timeout: 5000 };
    const { button } = await card("SQL", typeData);
    await expect.element(button).toBeDisabled();
  });

  it("leaves Save General Settings of a saved monitor alone", async () => {
    const { button } = await card("DOCKER", docker, false);
    await expect.element(button).toBeEnabled();
  });
});
