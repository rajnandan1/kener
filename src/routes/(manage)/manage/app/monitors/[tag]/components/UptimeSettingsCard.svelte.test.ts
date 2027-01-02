import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import type { MonitorRecord } from "$lib/server/types/db.js";
import UptimeSettingsCard from "./UptimeSettingsCard.svelte";

// The monitor_settings_json of each storeMonitorData request
function stubSave() {
  const sent: Record<string, unknown>[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (_url, init) => {
    sent.push(JSON.parse(JSON.parse(String(init?.body)).data.monitor_settings_json));
    return new Response("{}");
  });
  return sent;
}

afterEach(() => vi.restoreAllMocks());

describe("UptimeSettingsCard", () => {
  it("saves the formulas and keeps the other settings", async () => {
    const sent = stubSave();
    const other = {
      sharing_options: { showShareBadgeMonitor: false },
      monitor_status_history_days: { desktop: 30, mobile: 7 },
      value_display: { unit: "items" },
    };
    const uptimeSettings = { uptime_formula_numerator: "up", uptime_formula_denominator: "up + down" };
    const monitor = $state({
      tag: "api",
      monitor_settings_json: JSON.stringify({ ...other, uptime_formula_numerator: "up + degraded" }),
    } as MonitorRecord);
    const screen = await render(UptimeSettingsCard, { monitor, typeData: {}, uptimeSettings });

    await screen.getByRole("button", { name: "Save Uptime Settings" }).click();

    await expect.poll(() => sent).toEqual([{ ...other, ...uptimeSettings }]);
    await expect.poll(() => JSON.parse(monitor.monitor_settings_json!)).toEqual({ ...other, ...uptimeSettings });
  });
});
