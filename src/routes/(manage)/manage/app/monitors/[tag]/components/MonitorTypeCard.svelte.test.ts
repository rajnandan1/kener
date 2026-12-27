import { describe, expect, it, vi } from "vitest";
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
