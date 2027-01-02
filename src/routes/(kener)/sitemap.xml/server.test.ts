import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/controllers/siteDataController.js", () => ({
  GetSiteDataByKey: vi.fn(),
}));
vi.mock("$lib/server/controllers/pagesController.js", () => ({
  GetAllPages: vi.fn(),
}));
vi.mock("$lib/server/controllers/monitorsController.js", () => ({
  GetMonitors: vi.fn(),
}));

import { GetSiteDataByKey } from "$lib/server/controllers/siteDataController.js";
import { GetAllPages } from "$lib/server/controllers/pagesController.js";
import { GetMonitors } from "$lib/server/controllers/monitorsController.js";
import { GET } from "./+server";

async function locsFor(siteURL: string): Promise<string[]> {
  vi.mocked(GetSiteDataByKey).mockImplementation(async (key: string) => {
    if (key === "sitemap") return { mode: "auto", urls: [] } as never;
    if (key === "siteURL") return siteURL as never;
    return null as never;
  });
  vi.mocked(GetAllPages).mockResolvedValue([{ page_path: "" }, { page_path: "about" }] as never);
  vi.mocked(GetMonitors).mockResolvedValue([{ tag: "api" }] as never);
  const response = await GET({} as never);
  const xml = await response.text();
  return [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
}

describe("sitemap auto mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("KENER_BASE_PATH", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("writes no double slash after the scheme when the Site URL ends with a slash", async () => {
    const locs = await locsFor("https://status.example.com/");
    expect(locs.length).toBeGreaterThan(0);
    for (const loc of locs) {
      expect(loc.replace(/^https?:\/\//, "")).not.toContain("//");
    }
  });

  it("lists the home page at the Site URL with one slash", async () => {
    const locs = await locsFor("https://status.example.com/");
    expect(locs).toContain("https://status.example.com/");
    expect(locs).toContain("https://status.example.com/about");
    expect(locs).toContain("https://status.example.com/monitors/api");
  });
});
