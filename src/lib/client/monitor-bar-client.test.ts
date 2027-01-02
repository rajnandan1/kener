import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("$app/environment", () => ({ browser: true }));
vi.mock("$app/paths", () => ({ base: "", resolve: (path: string) => path }));

import { clearMonitorBarCache, requestMonitorBar, waitForMonitorBars } from "./monitor-bar-client";

const END = 1773201600;
const fetchBars = vi.fn(async (url: string) => {
  const query = new URL(url, "http://localhost").searchParams;
  return Response.json({
    data: Object.fromEntries(
      query
        .get("tags")!
        .split(",")
        .map((tag) => [tag, { name: `${tag} in ${query.get("timezone")}` }]),
    ),
  });
});

beforeEach(() => {
  clearMonitorBarCache();
  fetchBars.mockClear();
  vi.stubGlobal("fetch", fetchBars);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps the bars of two timezones apart when their day ends at the same second", async () => {
  const zones = ["America/New_York", "Etc/GMT+4"];
  const request = () => Promise.all(zones.map((zone) => requestMonitorBar("api", 90, END, zone)));

  const names = zones.map((zone) => `api in ${zone}`);
  expect((await request()).map((bars) => bars.name)).toEqual(names);
  expect((await request()).map((bars) => bars.name)).toEqual(names);
  expect(fetchBars).toHaveBeenCalledTimes(2);
});

it("splits more than 100 queued tags into requests of at most 100", async () => {
  const tags = Array.from({ length: 101 }, (_, i) => `m${String(i).padStart(3, "0")}`);
  const bars = await Promise.all(tags.map((tag) => requestMonitorBar(tag, 30, END, "America/New_York")));

  expect(bars.map((bar) => bar.name)).toEqual(tags.map((tag) => `${tag} in America/New_York`));
  expect(fetchBars).toHaveBeenCalledTimes(2);
  for (const [url] of fetchBars.mock.calls) {
    const sent = new URL(url, "http://localhost").searchParams.get("tags")!.split(",");
    expect(sent.length).toBeLessThanOrEqual(100);
  }
});

it("rejects a tag that the response leaves out, even constructor, and asks again", async () => {
  const leftOut = async () => Response.json({ data: {}, missingTags: ["constructor"] });
  const fetchNothing = vi.fn(leftOut);
  vi.stubGlobal("fetch", fetchNothing);
  const request = () => requestMonitorBar("constructor", 30, END, "America/New_York");

  await expect(request()).rejects.toThrow("Monitor data not found for tag: constructor");
  await expect(request()).rejects.toThrow("Monitor data not found for tag: constructor");
  expect(fetchNothing).toHaveBeenCalledTimes(2);
});

it("asks for all monitors of one timezone in one request", async () => {
  const request = () => Promise.all(["api", "db"].map((tag) => requestMonitorBar(tag, 30, END, "America/New_York")));

  const names = ["api in America/New_York", "db in America/New_York"];
  expect((await request()).map((bars) => bars.name)).toEqual(names);
  expect((await request()).map((bars) => bars.name)).toEqual(names);
  expect(fetchBars.mock.calls).toEqual([
    [`/dashboard-apis/monitor-bars?tags=api%2Cdb&endOfDayTodayAtTz=${END}&days=30&timezone=America%2FNew_York`],
  ]);
});

it("waitForMonitorBars resolves only after queued and in-flight requests finish", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolveGate) => (release = resolveGate));
  fetchBars.mockImplementationOnce(async (url: string) => {
    await gate;
    return Response.json({ data: { api: { name: url } } });
  });

  let barsLoaded = false;
  void requestMonitorBar("api", 90, END, "UTC").then(() => (barsLoaded = true));
  let waited = false;
  const wait = waitForMonitorBars().then(() => (waited = true));

  await new Promise((r) => setTimeout(r, 10));
  expect(waited).toBe(false);

  release();
  await wait;
  expect(barsLoaded).toBe(true);
  await expect(waitForMonitorBars()).resolves.toBeUndefined();
});
