import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { HEARTBEAT_SECRET_RULE } from "$lib/anywhere";
import type { HeartbeatMonitorTypeData } from "$lib/server/types/monitor";
import MonitorHeartbeat from "./monitor-heartbeat.svelte";

describe("monitor-heartbeat form", () => {
  it("builds the heartbeat URL from the typed heartbeat secret", async () => {
    const data = $state({ secretString: "old-secret-value" } as HeartbeatMonitorTypeData);
    const screen = await render(MonitorHeartbeat, { data, tag: "hb-mon" });

    await screen.getByLabelText("Heartbeat secret").fill("my-alertmanager-hb-01");

    await expect
      .element(screen.getByLabelText("Heartbeat URL"))
      .toHaveValue(`${window.location.origin}/ext/heartbeat/hb-mon/my-alertmanager-hb-01`);
    await expect.element(screen.getByLabelText("Heartbeat secret")).toBeValid();
    expect(data.secretString).toBe("my-alertmanager-hb-01");
  });

  it("marks a secret that breaks the rule as invalid", async () => {
    const data = $state({ secretString: "my-alertmanager-hb-01" } as HeartbeatMonitorTypeData);
    const screen = await render(MonitorHeartbeat, { data, tag: "hb-mon" });

    await expect.element(screen.getByText(HEARTBEAT_SECRET_RULE)).toBeVisible();

    await screen.getByLabelText("Heartbeat secret").fill("a/b?c");
    await expect.element(screen.getByLabelText("Heartbeat secret")).toBeInvalid();

    await screen.getByLabelText("Heartbeat secret").fill("abcdefghijk");
    await expect.element(screen.getByLabelText("Heartbeat secret")).toBeInvalid();

    await screen.getByLabelText("Heartbeat secret").fill("abcdefghijkl");
    await expect.element(screen.getByLabelText("Heartbeat secret")).toBeValid();
  });

  it("accepts the stored secret while unchanged, even one the rule would reject", async () => {
    const data = $state({ secretString: "ab" } as HeartbeatMonitorTypeData);
    const screen = await render(MonitorHeartbeat, { data, tag: "hb-mon" });
    const input = screen.getByLabelText("Heartbeat secret");

    await expect.element(input).toBeValid();

    await input.fill("abc");
    await expect.element(input).toBeInvalid();

    await input.fill("ab");
    await expect.element(input).toBeValid();
  });

  it("hides the DEGRADED minutes when skipped and keeps their value for later", async () => {
    const data = $state({
      secretString: "my-alertmanager-hb-01",
      degradedRemainingMinutes: 7,
      downRemainingMinutes: 12,
    } as HeartbeatMonitorTypeData);
    const before = JSON.stringify(data);
    const screen = await render(MonitorHeartbeat, { data, tag: "hb-mon" });
    const skip = screen.getByRole("checkbox", { name: "Skip DEGRADED" });
    const degraded = () => screen.container.querySelector<HTMLInputElement>("#hb-degraded");

    await expect.element(skip).not.toBeChecked();
    expect(degraded()?.value).toBe("7");
    expect(JSON.stringify(data)).toBe(before);

    await skip.click();
    await expect.element(skip).toBeChecked();
    expect(degraded()).toBeNull();
    expect(data).toMatchObject({ disableDegraded: true, degradedRemainingMinutes: 7 });

    await skip.click();
    await expect.element(skip).not.toBeChecked();
    expect(degraded()?.value).toBe("7");
    expect(data.disableDegraded).toBe(false);
  });

  it.each([
    [true, true],
    ["false", false],
  ])("reads a saved disableDegraded of %j as checked: %j", async (saved, checked) => {
    const data = $state({
      secretString: "my-alertmanager-hb-01",
      disableDegraded: saved,
    } as unknown as HeartbeatMonitorTypeData);
    const screen = await render(MonitorHeartbeat, { data, tag: "hb-mon" });
    const skip = screen.getByRole("checkbox", { name: "Skip DEGRADED" });

    if (checked) await expect.element(skip).toBeChecked();
    else await expect.element(skip).not.toBeChecked();
    expect(screen.container.querySelector("#hb-degraded") === null).toBe(checked);
    expect(data.disableDegraded).toBe(saved);
  });

  it("generates a secret once on load and lets the user clear it", async () => {
    const data = $state({} as HeartbeatMonitorTypeData);
    const screen = await render(MonitorHeartbeat, { data, tag: "hb-mon" });

    const generated = data.secretString;
    expect(generated).toMatch(/^[A-Za-z0-9._~-]{12,}$/);
    await expect.element(screen.getByLabelText("Heartbeat secret")).toHaveValue(generated);

    await screen.getByLabelText("Heartbeat secret").clear();

    await expect.element(screen.getByLabelText("Heartbeat secret")).toHaveValue("");
    await expect.element(screen.getByLabelText("Heartbeat secret")).toBeInvalid();
    expect(data.secretString).toBe("");
  });
});
