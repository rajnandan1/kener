import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { get } from "svelte/store";
import Trigger from "../../routes/(manage)/manage/app/triggers/[trigger_id]/+page.svelte";
import Harness from "./AdminI18n.harness.svelte";
import { contextKey, type AdminI18nContext } from "./context";

vi.mock("$app/state", () => ({
  page: {
    data: {
      trigger_id: "new",
      canSendEmail: true,
      webhook_template: { webhook_body: "" },
      discord_template: { discord_body: "" },
      slack_template: { slack_body: "" },
      email_template: { email_body: "", email_subject: "" },
    },
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each(["en", "pl", "cs"] as const)("accepts the displayed email sender example in %s", async (locale) => {
  // Capture the save request without creating a trigger or navigating away.
  const save = vi.fn<typeof fetch>(async () => Response.json({ error: "Test response" }));
  vi.stubGlobal("fetch", save);
  let i18n!: AdminI18nContext;
  await render(Harness, {
    initialLocale: locale,
    onContext: (value) => {
      i18n = value;
    },
  });
  const screen = await render(Trigger, { context: new Map([[contextKey, i18n]]) });
  const t = get(i18n.t);
  await screen.getByText(t("Webhook"), { exact: true }).click();
  await page.getByRole("option", { name: t("Email"), exact: true }).click();
  await screen.getByLabelText(t("Name") + " *", { exact: true }).fill("Test");
  await screen.getByLabelText(t("To (comma separated)") + " *", { exact: true }).fill("test@example.com");
  const from = screen.getByLabelText(t("From") + " *", { exact: true });
  const example = (from.element() as HTMLInputElement).placeholder;
  await from.fill(example);
  await screen.getByRole("button", { name: t("Create Trigger"), exact: true }).click();

  expect(save).toHaveBeenCalledTimes(1);
  const request = JSON.parse(String(save.mock.calls[0][1]?.body));
  expect(request.action).toBe("createUpdateTrigger");
  expect(JSON.parse(request.data.trigger_meta).from).toBe(example);
});
