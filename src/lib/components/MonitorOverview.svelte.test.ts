import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tick } from "svelte";
import { render } from "vitest-browser-svelte";
import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
import { timezone } from "$lib/stores/timezone";
import MonitorOverview from "./MonitorOverview.svelte";

const { requestMonitorBar } = vi.hoisted(() => ({ requestMonitorBar: vi.fn() }));
vi.mock("$lib/client/monitor-bar-client", () => ({
  requestMonitorBar,
  clearMonitorBarCache: vi.fn(),
  clearMonitorBarCacheForTag: vi.fn(),
}));

const answer = (uptime: string) => ({ uptime, uptimeData: [] }) as unknown as MonitorBarResponse;

async function renderThenSwitchTimezone() {
  const first = Promise.withResolvers<MonitorBarResponse>();
  const second = Promise.withResolvers<MonitorBarResponse>();
  requestMonitorBar.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const screen = await render(MonitorOverview, { monitorTag: "earth" });
  timezone.setTimezone("Asia/Tokyo");
  await vi.waitFor(() => expect(requestMonitorBar).toHaveBeenCalledTimes(2));
  return { screen, first, second };
}

describe("MonitorOverview", () => {
  beforeEach(() => {
    requestMonitorBar.mockReset();
    timezone.init();
    timezone.setTimezone("America/New_York");
  });

  afterEach(() => {
    timezone.setTimezone("UTC");
  });

  it("keeps the newer answer when the older one arrives late", async () => {
    const { screen, first, second } = await renderThenSwitchTimezone();
    second.resolve(answer("99"));
    await expect.element(screen.getByText("99%")).toBeInTheDocument();

    first.resolve(answer("11"));
    await first.promise;
    await tick();

    expect(screen.container.textContent).toContain("99%");
    expect(screen.container.textContent).not.toContain("11%");
  });

  it("shows no error when the older request fails late", async () => {
    const { screen, first, second } = await renderThenSwitchTimezone();
    second.resolve(answer("99"));
    await expect.element(screen.getByText("99%")).toBeInTheDocument();

    first.reject(new Error("offline"));
    await first.promise.catch(() => {});
    await tick();

    expect(screen.container.textContent).toContain("99%");
    expect(screen.container.textContent).not.toContain("offline");
  });

  it("keeps loading when the older answer arrives before the newer one", async () => {
    const { screen, first, second } = await renderThenSwitchTimezone();

    first.resolve(answer("11"));
    await first.promise;
    await tick();

    expect(screen.container.textContent).not.toContain("11%");
    second.resolve(answer("99"));
    await expect.element(screen.getByText("99%")).toBeInTheDocument();
  });

  it("refetches and clears group data when navigating to an SSL member monitor", async () => {
    const sslPending = Promise.withResolvers<MonitorBarResponse>();
    requestMonitorBar.mockResolvedValueOnce(answer("95.5")).mockReturnValueOnce(sslPending.promise);

    const screen = await render(MonitorOverview, { monitorTag: "core-group", monitorType: "GROUP" });
    await expect.element(screen.getByText("95.5%")).toBeInTheDocument();

    await screen.rerender({ monitorTag: "edge-ssl", monitorType: "SSL" });
    expect(screen.container.textContent).not.toContain("95.5%");
    expect(screen.container.textContent).not.toContain("UNKNOWN");

    sslPending.resolve({
      uptime: "99.98",
      uptimeData: [],
      monitorType: "SSL",
      sslExpiresAt: Date.now() + 30 * 86_400_000,
      sslTrusted: true,
      issuerCn: "R11",
      issuerO: "Let's Encrypt",
    } as unknown as MonitorBarResponse);

    await expect.element(screen.getByText("SECURED")).toBeInTheDocument();
    expect(screen.container.textContent).toContain("99.98%");
    expect(screen.container.textContent).toContain("CN=R11");
    expect(screen.container.textContent).not.toContain("Latency Trend");
  });
});
