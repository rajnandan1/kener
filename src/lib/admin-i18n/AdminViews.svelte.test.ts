import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import Harness from "./AdminViews.harness.svelte";

declare module "vitest/browser" {
  interface BrowserCommands {
    mockBadgeImages: () => Promise<void>;
    restoreBadgeImages: () => Promise<void>;
  }
}

const requests: Array<{ action: string; data?: Record<string, unknown> }> = [];
let alertLog:
  | {
      id: number;
      alert_status: "TRIGGERED" | "RESOLVED";
      monitor_tag: string;
      created_at: number;
      updated_at: number;
    }
  | undefined;

beforeEach(() => {
  requests.length = 0;
  alertLog = undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, options?: RequestInit) => {
      const body = JSON.parse(options?.body as string);
      requests.push(body);
      let result: unknown;
      switch (body.action) {
        case "getAllSiteData":
          result = {
            i18n: {
              defaultLocale: "pl",
              locales: [
                { code: "pl", selected: true },
                { code: "en", selected: true },
                { code: "fr", selected: true },
              ],
            },
            dateAndTimeFormat: { datePlusTime: "PPp", dateOnly: "PP", timeOnly: "HH:mm" },
            "test.provider": { isEnabled: false, requirements: {} },
          };
          break;
        case "getMonitors":
          result = body.data?.tag === "missing" ? [] : [{ id: 1, tag: "safe-tag", name: "Save", status: "ACTIVE" }];
          break;
        case "getPages":
          result = [];
          break;
        case "getSiteDataByKey":
          result = {};
          break;
        case "getAllAlertsPaginated":
          result = { alerts: alertLog ? [alertLog] : [], total: alertLog ? 1 : 0 };
          break;
        case "updateMonitorAlertV2Status":
          if (alertLog && alertLog.id === body.data.id) alertLog.alert_status = body.data.status;
          result = {};
          break;
        case "getMonitorAlertConfigById":
          result = {};
          break;
        case "getOidcSettingsMasked":
          result = { enabled: true, default_role_id: "member" };
          break;
        case "getOidcGroupRoleMappings":
          result = [];
          break;
        case "getRoles":
          result = [
            { id: "member", role_name: "Member", readonly: 1, status: "ACTIVE" },
            { id: "custom-member", role_name: "Member", readonly: 0, status: "ACTIVE" },
          ];
          break;
        default:
          throw new Error("Unexpected test action: " + body.action);
      }
      return { ok: true, json: async () => result } as Response;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.cookie = "kener_admin_locale=; Path=/; Max-Age=0";
});

describe("administrative language review regressions", () => {
  it("retranslates an already displayed missing monitor without refetching", async () => {
    const screen = await render(Harness, { view: "missing-monitor" });
    await expect.element(screen.getByText("Nie znaleziono monitora", { exact: true })).toBeVisible();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "cs");
    await expect.element(screen.getByText("Monitor nebyl nalezen", { exact: true })).toBeVisible();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Jazyk panelu" }), "en");
    await expect.element(screen.getByText("Monitor not found", { exact: true })).toBeVisible();
    expect(requests.filter(({ action, data }) => action === "getMonitors" && data?.tag === "missing")).toHaveLength(1);
  });

  describe("badge previews", () => {
    beforeEach(async () => {
      await commands.mockBadgeImages();
    });

    afterEach(async () => {
      await commands.restoreBadgeImages();
    });

    it.each([
      ["status", "Stan", "Status"],
      ["uptime", "Dostępność", "Uptime"],
      ["latency", "Opóźnienie", "Latency"],
    ] as const)(
      "localizes %s controls without changing the generated HTML or Markdown when switching panel languages",
      async (type, polishLabel, englishLabel) => {
        const screen = await render(Harness, { view: "badges" });
        await expect.element(screen.getByLabelText("Adres URL odznaki", { exact: true })).toBeInTheDocument();
        if (type !== "status") {
          await screen.getByLabelText("Typ odznaki", { exact: true }).click();
          await page.getByRole("option", { name: polishLabel, exact: true }).click();
        }
        await expect.element(screen.getByLabelText("Typ odznaki", { exact: true })).toHaveTextContent(polishLabel);
        const expectLoadedPreview = async (name: string) => {
          const preview = screen.getByRole("img", { name, exact: true });
          await expect.element(preview).toHaveAttribute("src", expect.stringContaining("/badge/_/" + type));
          await vi.waitFor(() => {
            const image = preview.element() as HTMLImageElement;
            expect(image.complete).toBe(true);
            expect(image.naturalWidth).toBeGreaterThan(0);
          });
        };
        const url = location.origin + "/badge/_/" + type;
        const expectEmbeds = async () => {
          expect((document.querySelector("#badge-url") as HTMLInputElement).value).toBe(url);
          await expect
            .element(screen.getByLabelText("HTML", { exact: true }))
            .toHaveValue(`<img src="${url}" alt="${englishLabel}" />`);
          await expect
            .element(screen.getByLabelText("Markdown", { exact: true }))
            .toHaveValue(`![${englishLabel}](${url})`);
        };
        await expectEmbeds();
        await expectLoadedPreview("Podgląd odznaki");
        await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "en");
        await expect.element(screen.getByLabelText("Badge Type", { exact: true })).toHaveTextContent(englishLabel);
        await expectEmbeds();
        await expectLoadedPreview("Badge preview");
        await userEvent.selectOptions(screen.getByRole("combobox", { name: "Panel language" }), "pl");
        await expect.element(screen.getByLabelText("Typ odznaki", { exact: true })).toHaveTextContent(polishLabel);
        await expectEmbeds();
        await expectLoadedPreview("Podgląd odznaki");
      },
    );

    it("uses the public default and explicit badge language for both snippets, preserving the monitor name", async () => {
      const screen = await render(Harness, { view: "badges" });
      const choose = async (label: string, option: string) => {
        await screen.getByLabelText(label, { exact: true }).click();
        await page.getByRole("option", { name: option, exact: true }).click();
      };
      const expectSnippets = async (suffix: string, alt: string) => {
        const url = location.origin + "/badge/safe-tag/" + suffix;
        await expect
          .element(screen.getByLabelText("HTML", { exact: true }))
          .toHaveValue(`<img src="${url}" alt="Save ${alt}" />`);
        await expect.element(screen.getByLabelText("Markdown", { exact: true })).toHaveValue(`![Save ${alt}](${url})`);
      };
      await expect.element(screen.getByLabelText("Język", { exact: true })).toHaveTextContent("polski");
      await choose("Monitor", "Save");
      await expectSnippets("status", "Status");
      await choose("Język", "angielski");
      await expectSnippets("status?locale=en", "Status");
      await choose("Język", "francuski");
      await expectSnippets("status?locale=fr", "Statut");
      await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "en");
      await expect.element(screen.getByLabelText("Language", { exact: true })).toHaveTextContent("French");
      await expectSnippets("status?locale=fr", "Statut");
      await choose("Badge Type", "Uptime");
      await expectSnippets("uptime", "Uptime");
      await choose("Badge Type", "Latency");
      await expectSnippets("latency", "Latency");
      await choose("Badge Type", "Status");
      await expectSnippets("status?locale=fr", "Statut");
      await choose("Language", "Polish");
      await expectSnippets("status", "Status");
    });
  });

  it("uses the selected public language for date previews, independently of the panel language", async () => {
    const screen = await render(Harness, { view: "internationalization" });
    const plMonth = new Intl.DateTimeFormat("pl", { month: "long" }).format(new Date());
    const enMonth = new Intl.DateTimeFormat("en", { month: "long" }).format(new Date());
    await expect.element(screen.getByLabelText("Domyślny język", { exact: true })).toHaveTextContent("polski");
    await expect
      .element(screen.getByRole("checkbox", { name: "duński", exact: true }))
      .toHaveAttribute("id", "locale-dk");
    await screen.getByLabelText("Tylko data", { exact: true }).fill("LLLL");
    await expect.element(screen.getByText("Podgląd: " + plMonth, { exact: true })).toBeInTheDocument();
    await screen.getByLabelText("Domyślny język", { exact: true }).click();
    await page.getByRole("option", { name: "angielski", exact: true }).click();
    await expect.element(screen.getByText("Podgląd: " + enMonth, { exact: true })).toBeInTheDocument();
    await expect.element(screen.getByRole("button", { name: "Zapisz języki", exact: true })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "en");
    await screen.getByLabelText("Default Language", { exact: true }).click();
    await page.getByRole("option", { name: "Polish", exact: true }).click();
    await expect.element(screen.getByText("Preview: " + plMonth, { exact: true })).toBeInTheDocument();
    expect(requests.every((request) => request.action !== "storeSiteData")).toBe(true);
  });

  it("localizes both empty alert-log branches and keeps filter values unchanged in requests", async () => {
    const screen = await render(Harness, { view: "alert-logs" });
    await expect.element(screen.getByText("Ten alert nie został jeszcze wyzwolony.")).toBeInTheDocument();
    const filter = screen.getByRole("button", { name: "Filtruj alerty według stanu", exact: true });
    await expect.element(filter).toHaveTextContent("Wszystkie stany");
    await filter.click();
    await page.getByRole("option", { name: "Wyzwolony", exact: true }).click();
    await expect.element(screen.getByText("Nie znaleziono wyzwolonych alertów.")).toBeInTheDocument();
    await expect.element(filter).toHaveTextContent("Wyzwolony");
    await filter.click();
    await page.getByRole("option", { name: "Rozwiązany", exact: true }).click();
    await expect.element(screen.getByText("Nie znaleziono rozwiązanych alertów.")).toBeInTheDocument();
    await expect.element(filter).toHaveTextContent("Rozwiązany");
    expect(
      requests.filter((request) => request.action === "getAllAlertsPaginated").map((request) => request.data?.status),
    ).toEqual(["ALL", "TRIGGERED", "RESOLVED"]);
  });

  it.each([
    ["pl", "TRIGGERED", "WYZWOLONY", "RESOLVED", "ROZWIĄZANY", "Stan został zmieniony na ROZWIĄZANY"],
    ["cs", "RESOLVED", "VYŘEŠENO", "TRIGGERED", "SPUŠTĚNO", "Stav byl změněn na SPUŠTĚNO"],
  ] as const)(
    "localizes the alert update notification in %s while keeping the API status code",
    async (locale, initialStatus, currentLabel, newStatus, newLabel, notification) => {
      alertLog = {
        id: 42,
        alert_status: initialStatus,
        monitor_tag: "safe-tag",
        created_at: 1735732800,
        updated_at: 1735732800,
      };
      const screen = await render(Harness, { view: "alert-logs" });
      if (locale === "cs") await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "cs");

      await screen.getByRole("button", { name: currentLabel, exact: true }).click();
      await page.getByRole("option", { name: newLabel, exact: true }).click();
      await expect.element(page.getByText(notification, { exact: true })).toBeVisible();
      expect(requests.filter(({ action }) => action === "updateMonitorAlertV2Status")).toEqual([
        { action: "updateMonitorAlertV2Status", data: { id: 42, status: newStatus } },
      ]);
    },
  );

  it("translates readonly role names in OIDC while retaining an identically named custom role", async () => {
    const screen = await render(Harness, { view: "oidc" });
    await expect.element(screen.getByText("Możesz przeglądać te ustawienia.", { exact: false })).toBeVisible();
    const selector = screen.getByLabelText("Domyślna rola", { exact: true });
    await expect.element(selector).toHaveTextContent("Użytkownik");
    await selector.click();
    await expect.element(page.getByRole("option", { name: "Użytkownik", exact: true })).toBeInTheDocument();
    await page.getByRole("option", { name: "Member", exact: true }).click();
    await expect.element(selector).toHaveTextContent("Member");
    expect(requests.every((request) => request.action !== "storeSiteData")).toBe(true);
  });

  it("displays state adjectives rather than action verbs in provider settings", async () => {
    const screen = await render(Harness, { view: "provider" });
    const selector = screen.getByLabelText("Stan", { exact: true });
    await expect.element(selector).toHaveTextContent("Wyłączony");
    await selector.click();
    await page.getByRole("option", { name: "Włączony", exact: true }).click();
    await expect.element(selector).toHaveTextContent("Włączony");
    expect(requests.every((request) => request.action !== "storeSiteData")).toBe(true);
  });

  it("localizes confirmation instructions without changing technical phrases or user content", async () => {
    const screen = await render(Harness, { view: "danger" });
    const input = screen.getByLabelText("Aby potwierdzić, wpisz delete Save", { exact: true });
    const remove = screen.getByRole("button", { name: "Usuń monitor", exact: true });
    await expect.element(remove).toBeDisabled();
    await input.fill("delete Zapisz");
    await expect.element(remove).toBeDisabled();
    await input.fill("delete Save");
    await expect.element(remove).toBeEnabled();
    expect(requests).toHaveLength(0);
  });
});
