import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-svelte";
// svelte-codemirror-editor CSS fails to load under the tailwind vite plugin in browser tests
vi.mock("svelte-codemirror-editor", () => ({ default: () => {} }));
import MonitorPage from "./+page.svelte";

const saved = { id: 7, tag: "saved-mon", name: "Saved monitor", monitor_type: "API", type_data: '{"url":"x"}' };
let answerMonitor: () => void;

beforeEach(() => {
  const held = new Promise<void>((resolve) => (answerMonitor = resolve));
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { action, data } = JSON.parse(String(init.body));
    if (action === "getMonitors" && data.tag) {
      await held;
      return Response.json([saved]);
    }
    if (action === "getPages" || action === "getMonitors") return Response.json([]);
    return Response.json(action === "getMonitoringDataPaginated" ? { data: [], total: 0 } : {});
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = (tag: string) => ({ params: { tag }, data: { dockerDefaults: {} } }) as never;

it("starts the new monitor form empty after a saved monitor", async () => {
  const screen = await render(MonitorPage, props("saved-mon"));
  answerMonitor();
  // A saved monitor opens on Configuration
  await screen.getByRole("button", { name: "General Settings" }).click();
  await expect.element(screen.getByLabelText("Name")).toHaveValue("Saved monitor");

  await screen.rerender(props("new"));
  await expect.element(screen.getByLabelText("Name")).toHaveValue("");
  await expect.element(screen.getByLabelText("Tag")).toHaveValue("");
  // Without the id of the saved monitor, Test Monitor and Create Monitor act on the form
  expect(screen.getByRole("button", { name: "Save Monitor Type Settings" }).elements()).toHaveLength(0);
});

it("drops a monitor that arrives after the page moved to a new one", async () => {
  const screen = await render(MonitorPage, props("saved-mon"));
  await screen.rerender(props("new"));
  await expect.element(screen.getByLabelText("Name")).toHaveValue("");

  answerMonitor();
  await new Promise((resolve) => setTimeout(resolve, 100));
  await expect.element(screen.getByLabelText("Name")).toHaveValue("");
});
