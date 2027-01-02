import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tick } from "svelte";
import { render } from "vitest-browser-svelte";
import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
import { timezone } from "$lib/stores/timezone";
import MonitorOverview from "./MonitorOverview.svelte";

const { requestMonitorBar } = vi.hoisted(() => ({ requestMonitorBar: vi.fn() }));
vi.mock("$lib/client/monitor-bar-client", () => ({ requestMonitorBar, clearMonitorBarCache: vi.fn() }));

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
});

describe("MonitorOverview value display", () => {
  const data = (display: MonitorBarResponse["display"], value: string) =>
    ({
      uptime: "100",
      uptimeData: [],
      avgLatency: value,
      minLatency: value,
      maxLatency: value,
      display,
    }) as unknown as MonitorBarResponse;

  beforeEach(() => {
    requestMonitorBar.mockReset();
    timezone.init();
  });

  it("puts the label and unit where the latency texts are", async () => {
    requestMonitorBar.mockResolvedValue(data({ unit: "°C", label: "Water inlet" }, "17.3 °C"));
    const screen = await render(MonitorOverview, { monitorTag: "temp" });

    for (const text of ["Water inlet (Minimum)", "Water inlet (Average)", "Water inlet (Maximum)"]) {
      await expect.element(screen.getByText(text, { exact: true }).first()).toBeInTheDocument();
    }
    await expect.element(screen.getByText("17.3 °C").first()).toBeInTheDocument();
    expect(screen.container.textContent).toContain("Status history and trend");
    expect(screen.container.textContent?.toLowerCase()).not.toContain("latency");
  });

  it("keeps the latency texts without a value display", async () => {
    requestMonitorBar.mockResolvedValue(data(null, "17ms"));
    const screen = await render(MonitorOverview, { monitorTag: "api" });

    for (const text of ["Status history and latency trend", "Latency Trend", "Average Latency"]) {
      await expect.element(screen.getByText(text).first()).toBeInTheDocument();
    }
  });
});
