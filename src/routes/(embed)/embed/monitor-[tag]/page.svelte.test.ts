import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-svelte";
import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
import MonitorEmbed from "./+page.svelte";

const DAY_MS = 86_400_000;
const data = { monitorTag: "cert", days: 90, endOfDayTodayAtTz: 1773201600, theme: "", localTz: "UTC" };

const renderEmbed = async (response: Partial<MonitorBarResponse>) => {
  const fetchBar = vi.fn(
    async () => new Response(JSON.stringify({ uptime: "99.98", avgLatency: "17ms", uptimeData: [], ...response })),
  );
  vi.stubGlobal("fetch", fetchBar);
  const screen = await render(MonitorEmbed, { data });
  await expect.element(screen.getByText("99.98%")).toBeInTheDocument();
  const row = () => screen.getByText("99.98%").element().closest("div")!.textContent!.replace(/\s+/g, " ").trim();
  return { fetchBar, row };
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("monitor status embed", () => {
  // Keep first: the SSL clock starts its interval once, and it must start on the fake timers
  it("turns INSECURE when the certificate expires, without a new request", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "Date"] });
    const { fetchBar, row } = await renderEmbed({
      monitorType: "SSL",
      sslExpiresAt: Date.now() + 10_000,
      sslTrusted: true,
    });
    expect(row()).toBe("SECURED · 99.98% Uptime 0.0h Time Remaining");

    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(row()).toBe("INSECURE · 99.98% Uptime 0.0h Time Remaining"));
    expect(fetchBar).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a valid certificate", Date.now() + 30.5 * DAY_MS, "SECURED · 99.98% Uptime 30.5d Time Remaining"],
    ["an expired certificate", Date.now() - DAY_MS, "INSECURE · 99.98% Uptime 0.0h Time Remaining"],
    ["no certificate data", null, "UNKNOWN · 99.98% Uptime — Time Remaining"],
  ])("shows %s in place of the latency", async (_name, sslExpiresAt, text) => {
    const { row } = await renderEmbed({ monitorType: "SSL", sslExpiresAt, sslTrusted: true });
    expect(row()).toBe(text);
  });

  it.each([
    ["another monitor", { monitorType: "API" }, "99.98% Uptime 17ms Avg Latency"],
    [
      "an SSL monitor with a value display",
      { monitorType: "SSL", sslExpiresAt: Date.now() + DAY_MS, display: { unit: "days", label: "Days left" } },
      "99.98% Uptime 17ms Days left (Average)",
    ],
  ])("keeps the value of %s", async (_name, response, text) => {
    const { row } = await renderEmbed(response);
    expect(row()).toBe(text);
  });
});
