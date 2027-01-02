import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-svelte";
import { timezone } from "$lib/stores/timezone";
import { clearMonitorBarCache } from "$lib/client/monitor-bar-client";
import MonitorOverview from "$lib/components/MonitorOverview.svelte";
import HomePage from "./+page.svelte";
import StatusPage from "./[page_path]/+page.svelte";
import MonitorEmbed from "../(embed)/embed/monitor-[tag]/+page.svelte";
import LatencyEmbed from "../(embed)/embed/latency-[tag]/+page.svelte";

vi.mock("$lib/components/ThemePlus.svelte", () => ({ default: () => {} }));
vi.mock("$lib/components/EventsCard.svelte", () => ({ default: () => {} }));

const pageData = { monitorTags: ["api"], pageDetails: {}, pageStatus: {}, isMobile: false };
const embedData = { monitorTag: "api", days: 7, endOfDayTodayAtTz: 1773201600, metric: "average", height: 100 };
const fetchBars = vi.fn(async (_url: string) => new Response(null, { status: 500 }));
const requestedTimezones = () =>
  fetchBars.mock.calls.map(([url]) => new URL(url, "http://localhost").searchParams.get("timezone"));

beforeEach(() => {
  timezone.init();
  timezone.setTimezone("America/New_York");
  clearMonitorBarCache();
  fetchBars.mockClear();
  vi.stubGlobal("fetch", fetchBars);
});
afterEach(() => {
  cleanup();
  timezone.setTimezone("UTC");
  vi.unstubAllGlobals();
});

it.each([
  ["home page", HomePage, { data: pageData }],
  ["status page", StatusPage, { data: pageData }],
  ["monitor page", MonitorOverview, { monitorTag: "api" }],
])(
  "%s asks for bars again when the visitor picks a timezone with the same midnight",
  async (_name, component, props) => {
    await render(component as typeof MonitorOverview, props as never);
    await vi.waitFor(() => expect(requestedTimezones()).toEqual(["America/New_York"]));

    timezone.setTimezone("America/Toronto");
    await vi.waitFor(() => expect(requestedTimezones()).toEqual(["America/New_York", "America/Toronto"]));
  },
);

it.each([
  ["monitor embed", MonitorEmbed],
  ["latency embed", LatencyEmbed],
])("%s asks for bars in the visitor's timezone", async (_name, component) => {
  await render(component as typeof MonitorEmbed, { data: { ...embedData, localTz: "Etc/GMT+4" } } as never);
  await vi.waitFor(() => expect(requestedTimezones()).toEqual(["Etc/GMT+4"]));
});
