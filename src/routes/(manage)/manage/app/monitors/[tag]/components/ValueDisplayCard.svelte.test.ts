import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import type { MonitorRecord } from "$lib/server/types/db.js";
import ValueDisplayCard from "./ValueDisplayCard.svelte";

const other = { sharing_options: { showShareBadgeMonitor: false }, uptime_formula_numerator: "up" };

// The monitor_settings_json of each storeMonitorData request
function stubSave() {
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (_url, init) => {
    sent.push(JSON.parse(JSON.parse(String(init?.body)).data.monitor_settings_json));
    return new Response("{}");
  });
  return sent;
}

async function card(settings: object) {
  const monitor = $state({ tag: "api", monitor_settings_json: JSON.stringify(settings) } as MonitorRecord);
  const screen = await render(ValueDisplayCard, { monitor, typeData: {} });
  const save = () => screen.getByRole("button", { name: "Save Value Display" }).click();
  return { monitor, screen, save };
}

afterEach(() => vi.restoreAllMocks());

describe("ValueDisplayCard", () => {
  it("saves the fields and keeps the other settings", async () => {
    const sent = stubSave();
    const { monitor, screen, save } = await card(other);

    await screen.getByLabelText("Label").fill(" Queue length ");
    await screen.getByRole("switch").click();
    await screen.getByLabelText("Unit").fill("items");
    await screen.getByLabelText("Decimals").fill("0");
    await save();

    const expected = { ...other, value_display: { unit: "items", decimals: 0, label: "Queue length" } };
    await expect.poll(() => sent).toEqual([expected]);
    await expect.poll(() => JSON.parse(monitor.monitor_settings_json!)).toEqual(expected);
  });

  it("saves an empty unit as a number without a unit", async () => {
    const sent = stubSave();
    const { screen, save } = await card({});

    await screen.getByRole("switch").click();
    await save();

    await expect.poll(() => sent).toEqual([{ value_display: { unit: "" } }]);
  });

  it("removes unit and decimals with the switch, then value_display when nothing is set", async () => {
    const sent = stubSave();
    const { screen, save } = await card({ ...other, value_display: { unit: "°C", decimals: 1, label: "Inlet" } });

    await screen.getByRole("switch").click();
    await save();
    await expect.poll(() => sent[0]).toEqual({ ...other, value_display: { label: "Inlet" } });

    await screen.getByLabelText("Label").fill("");
    await save();
    await expect.poll(() => sent[1]).toEqual(other);
  });
});
