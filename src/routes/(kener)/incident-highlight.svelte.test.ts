import { assert, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { i18n } from "$lib/stores/i18n";
import type { PageData } from "./incidents/[incident_id]/$types";

// A direct visit loads only the public layout's styles.
import "./+layout.svelte";
import IncidentPage from "./incidents/[incident_id]/+page.svelte";

vi.mock("$lib/components/ThemePlus.svelte", () => ({ default: () => {} }));
vi.mock("$app/state", () => ({
  page: { data: { dateAndTimeFormat: { datePlusTime: "PPp" } } },
}));

it("highlights fenced code when opening a public incident without visiting the docs", async () => {
  await i18n.loadTranslations("en");
  const comment = "```js\nconst attempts = 3;\n```";
  const timestamp = 1768478400;
  const date = new Date(timestamp * 1000);
  const fields = { id: 1, state: "MONITORING", status: "ACTIVE", created_at: date, updated_at: date };
  const data: Pick<PageData, "siteName" | "incident" | "affectedMonitors" | "comments"> = {
    siteName: "Status",
    incident: {
      ...fields,
      title: "Deploy",
      start_date_time: timestamp,
      end_date_time: null,
      is_global: "YES",
      incident_type: "INCIDENT",
    },
    affectedMonitors: [],
    comments: [{ ...fields, incident_id: 1, commented_at: timestamp, comment }],
  };
  const { container } = await render(IncidentPage, { data: data as PageData });

  const code = container.querySelector("pre code.hljs");
  const keyword = code?.querySelector(".hljs-keyword");
  assert(code && keyword, "Expected a highlighted JavaScript keyword in the incident update");
  expect(keyword.textContent).toBe("const");
  expect(getComputedStyle(keyword).color).not.toBe(getComputedStyle(code).color);
});
