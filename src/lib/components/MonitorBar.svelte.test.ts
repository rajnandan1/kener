import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
import MonitorBar from "./MonitorBar.svelte";

const data = (externalUrl: string | null) =>
  ({
    name: "API",
    description: "",
    image: null,
    externalUrl,
    monitorType: "API",
    currentStatus: "UP",
    uptime: "100",
    avgLatency: "10ms",
    uptimeData: [],
    fromTimeStamp: 1768392000,
    toTimeStamp: 1768478400,
  }) as unknown as MonitorBarResponse;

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
