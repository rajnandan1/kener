import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import MonitorBar from "./MonitorBar.svelte";
import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";

const baseData: MonitorBarResponse = {
  name: "Test Monitor",
  description: "",
  image: null,
  currentStatus: "UP",
  uptime: "99.9",
  avgLatency: "250ms",
  minLatency: "10ms",
  maxLatency: "900ms",
  currentLatency: "123ms",
  uptimeData: [],
  externalUrl: null,
  fromTimeStamp: 1768478400,
  toTimeStamp: 1768564799,
};

// compact=true leaves out the calendar and the date labels, which need the page stores.
const bar = (latencyDisplay?: Record<string, boolean>, data: Partial<MonitorBarResponse> = {}) =>
  render(MonitorBar, {
    tag: "test",
    prefetchedData: { ...baseData, ...data },
    compact: true,
    latencyDisplay: latencyDisplay as never,
  });

// The small lines under the uptime, with non-breaking spaces made plain
const lines = (container: Element) =>
  [...container.querySelectorAll("span.text-xs")].map((el) => el.textContent?.replaceAll("\u00a0", " ").trim());

describe("MonitorBar latency display", () => {
  it("shows the average as a bare value by default", async () => {
    const { container } = await bar();
    expect(lines(container)).toEqual(["250ms"]);
    expect(container.querySelector("span.text-xs")?.className).toBe("text-muted-foreground text-right text-xs");
  });

  it("keeps the bare value for a saved setting with the average only", async () => {
    const { container } = await bar({ avg: true });
    expect(lines(container)).toEqual(["250ms"]);
  });

  it("labels the values once another one is on", async () => {
    const { container } = await bar({ current: true, min: true, max: true });
    expect(lines(container)).toEqual(["now: 123ms · avg: 250ms · min: 10ms · max: 900ms"]);
  });

  it("isolates each label and value, and keeps the separator with its part", async () => {
    const { container } = await bar({ current: true });
    const text = (el: Element) => el.textContent?.replace(/\s+/g, " ").trim();
    expect([...container.querySelectorAll("bdi")].map(text)).toEqual(["now:", "123ms", "avg:", "250ms"]);
    expect([...container.querySelectorAll("span.text-xs > span.inline-block")].map(text)).toEqual([
      "now: 123ms ·",
      "avg: 250ms",
    ]);
  });

  it("labels a value that is on by itself", async () => {
    const { container } = await bar({ avg: false, min: true });
    expect(lines(container)).toEqual(["min: 10ms"]);
  });

  it("renders no line when every value is off", async () => {
    const { container } = await bar({ avg: false });
    expect(lines(container)).toEqual([]);
  });

  it("renders no line when the only chosen value has no reading", async () => {
    const { container } = await bar({ current: true, avg: false }, { currentLatency: "" });
    expect(lines(container)).toEqual([]);
  });

  it("keeps the certificate text of an SSL monitor", async () => {
    const { container } = await bar(
      { current: true, avg: false, min: true },
      { monitorType: "SSL", sslExpiresAt: null },
    );
    expect(lines(container)).toEqual(["Time Remaining: —"]);
  });

  it("isolates each label and value of the certificate lines", async () => {
    const { container } = await bar({}, { monitorType: "SSL", sslExpiresAt: Date.now() + 41 * 86400000 });
    const parts = [...container.querySelectorAll("bdi")].map((el) => el.textContent?.trim());
    expect(parts).toEqual([
      "Time Remaining:",
      "41.0d",
      "Expires At:",
      expect.stringMatching(/\d{4} \d{2}:\d{2}:\d{2}$/),
    ]);
    expect(lines(container)[0]).toBe("Time Remaining: 41.0d");
  });
});

const data = (externalUrl: string | null): MonitorBarResponse => ({
  ...baseData,
  name: "API",
  monitorType: "API",
  externalUrl,
});

const url = "https://example.com:8080/api/health?region=eu";
const label = "example.com:8080/api/health";

describe("MonitorBar Service URL", () => {
  it.each([{ grid: false }, { grid: true }])("links to the Service URL, grid: $grid", async ({ grid }) => {
    const screen = await render(MonitorBar, { tag: "api", prefetchedData: data(url), grid });

    const link = screen.getByRole("link", { name: label });
    await expect.element(link).toHaveAttribute("href", url);
    await expect.element(link).toHaveAttribute("target", "_blank");
    await expect.element(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it.each([{ grid: false }, { grid: true }])("has no link when compact, grid: $grid", async ({ grid }) => {
    const screen = await render(MonitorBar, { tag: "api", prefetchedData: data(url), compact: true, grid });

    await expect.element(screen.getByRole("link", { name: "API" })).toBeInTheDocument();
    await expect.element(screen.getByRole("link", { name: label })).not.toBeInTheDocument();
  });

  it("has only the title link without a Service URL", async () => {
    const screen = await render(MonitorBar, { tag: "api", prefetchedData: data(null) });

    await expect.element(screen.getByRole("link", { name: "API" })).toBeInTheDocument();
    expect(screen.container.querySelectorAll("a")).toHaveLength(1);
  });
});
