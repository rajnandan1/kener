import { describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/controllers/controller.js", () => ({
  GetMonitors: vi.fn(),
  GetLatestMonitoringData: vi.fn(),
  GetLatestStatusActiveAll: vi.fn(async () => ({ status: "UP" })),
}));
vi.mock("$lib/color.js", () => ({
  default: vi.fn(async () => ({
    UP: "#00dfa2",
    DOWN: "#ff0060",
    DEGRADED: "#ffb84c",
    MAINTENANCE: "#6366f1",
    NO_DATA: "#f1f5f8",
  })),
}));
vi.mock("$lib/server/cache/setGet.js", () => ({ GetLastMonitoringValue: vi.fn() }));

import { GET } from "./+server";

async function dot(fillColor: string, animate = "") {
  const url = new URL("http://localhost/badge/_/dot");
  url.searchParams.set("fillColor", fillColor);
  if (animate) url.searchParams.set("animate", animate);
  return (await GET({ params: { tag: "_" }, url } as never)).text();
}

describe("GET /badge/[tag]/dot fillColor", () => {
  it.each(["", "ping"])("drops a value that would close the attribute (animate=%s)", async (animate) => {
    const svg = await dot('"/><script>alert(document.domain)</script><circle fill="', animate);

    expect(svg).not.toContain("<script>");
    expect(svg).toContain('fill="#00dfa2"');
  });

  it.each(["#ff0000", "#f00a", "red", "rgb(255, 0, 0)", "hsl(0, 100%, 50%)"])("keeps the color %s", async (color) => {
    expect(await dot(color)).toContain(`fill="${color}"`);
  });
});
