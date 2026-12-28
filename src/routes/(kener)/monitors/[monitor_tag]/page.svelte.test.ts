import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-svelte";
import { clearMonitorBarCache } from "$lib/client/monitor-bar-client";
import MonitorPage from "./+page.svelte";

vi.mock("$lib/components/ThemePlus.svelte", () => ({ default: () => {} }));
vi.mock("$app/state", () => ({
  page: {
    data: { dateAndTimeFormat: { datePlusTime: "yyyy-MM-dd HH:mm", dateOnly: "yyyy-MM-dd" } },
    url: new URL("http://localhost/"),
  },
}));

const uptimes: Record<string, string> = { group: "11.1", member: "99.9" };
const fetchBars = vi.fn(async (input: string) => {
  const tag = new URL(input, "http://localhost").searchParams.get("tags") ?? "";
  return Response.json({ data: { [tag]: { uptime: uptimes[tag], uptimeData: [] } } });
});
const requestedTags = () =>
  fetchBars.mock.calls.map(([url]) => new URL(url, "http://localhost").searchParams.get("tags"));

const pageData = (monitorTag: string, maxDays: number) => ({
  data: {
    monitorTag,
    monitorName: monitorTag,
    maxDays,
    monitorLastStatus: "UP",
    monitorLastStatusTimestamp: 1773201600,
  },
});

beforeEach(() => {
  clearMonitorBarCache();
  fetchBars.mockClear();
  vi.stubGlobal("fetch", fetchBars);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("starts the description of another monitor closed", async () => {
  const long = (tag: string) => ({
    data: { ...pageData(tag, 90).data, monitorDescription: `${tag} ${"long text ".repeat(20)}` },
  });
  const screen = await render(MonitorPage, long("group") as never);
  await screen.getByRole("button", { name: "Read more" }).click();
  await expect.element(screen.getByRole("button", { name: "Read less" })).toBeInTheDocument();

  await screen.rerender(long("member") as never);
  await expect.element(screen.getByRole("button", { name: "Read more" })).toBeInTheDocument();
  // Leave no request open for the next test
  await expect.element(screen.getByText("99.9%")).toBeInTheDocument();
});

it("loads the overview again for another monitor", async () => {
  const screen = await render(MonitorPage, pageData("group", 90) as never);
  await expect.element(screen.getByText("11.1%")).toBeInTheDocument();

  await screen.rerender(pageData("member", 90) as never);
  await expect.element(screen.getByText("99.9%")).toBeInTheDocument();
  expect(requestedTags()).toEqual(["group", "member"]);
});

it("drops a day range that the other monitor does not have", async () => {
  const screen = await render(MonitorPage, pageData("group", 90) as never);
  await screen.getByRole("button", { name: "90 Days" }).click();
  await screen.getByRole("menuitem", { name: "1 Day", exact: true }).click();
  await expect.element(screen.getByRole("button", { name: "1 Day" })).toBeInTheDocument();

  await screen.rerender(pageData("member", 7) as never);
  await expect.element(screen.getByRole("button", { name: "7 Days" })).toBeInTheDocument();
  await expect.element(screen.getByText("99.9%")).toBeInTheDocument();
});
