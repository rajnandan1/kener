import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { marked } from "marked";
import { render } from "vitest-browser-svelte";
import Harness from "./AdminViews.harness.svelte";

declare module "vitest/browser" {
  interface BrowserCommands {
    mockBadgeImages: () => Promise<void>;
    restoreBadgeImages: () => Promise<void>;
  }
}

const requests: Array<{ action: string; data?: Record<string, unknown> }> = [];
let publicDefault: string | null;
let frenchEnabled: boolean;
let monitorName: string;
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
  publicDefault = "pl";
  frenchEnabled = true;
  monitorName = "Save";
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
            i18n: publicDefault && {
              defaultLocale: publicDefault,
              locales: [
                { code: "pl", selected: true },
                { code: "en", selected: true },
                { code: "fr", selected: frenchEnabled },
              ],
            },
            dateAndTimeFormat: { datePlusTime: "PPp", dateOnly: "PP", timeOnly: "HH:mm" },
            "test.provider": { isEnabled: false, requirements: {} },
          };
          break;
        case "getMonitors":
          result =
            body.data?.tag === "missing" ? [] : [{ id: 1, tag: "safe-tag", name: monitorName, status: "ACTIVE" }];
          break;
        case "createMonitorAlertConfig":
        case "createMaintenance":
          // Capture the request without navigating away from the test.
          result = { error: "Test response" };
          break;
        case "getTriggers":
        case "getPages":
          result = [];
          break;
        case "getSiteDataByKey":
          result = {};
          break;
        case "getIncidents":
          result = {
            incidents: [
              {
                id: 1,
                title: "Save",
                start_date_time: 1768478400,
                end_date_time: 1768482000,
                state: "INVESTIGATING",
                monitors: [
                  { tag: "DOWN", impact_type: "DOWN", monitor_impact: "UP" },
                  { monitor_tag: "Delete", impact_type: "", monitor_impact: "DEGRADED" },
                ],
              },
            ],
            total: 1,
          };
          break;
        case "getAlertConfigsPaginated":
          result = {
            configs: [
              {
                id: 1,
                alert_for: "STATUS",
                alert_value: "DOWN",
                failure_threshold: 3,
                success_threshold: 1,
                severity: "WARNING",
                is_active: "YES",
              },
              {
                id: 2,
                alert_for: "LATENCY",
                alert_value: " 250 ",
                failure_threshold: 3,
                success_threshold: 1,
                severity: "WARNING",
                is_active: "YES",
              },
            ],
            total: 2,
          };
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
  it("keeps the reset confirmation conditional and the submitted address intact when switching languages", async () => {
    const screen = await render(Harness, { view: "forgot" });
    const email = "test+pl@example.com";
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({}));
    await screen.getByLabelText("E-mail", { exact: true }).fill(email);
    await screen.getByRole("button", { name: "Wyślij link resetowania" }).click();
    await expect.element(screen.getByText("Jeśli dla konta " + email + " można zresetować hasło,")).toBeVisible();
    await expect.element(screen.getByText("Nie wysyłamy linku, jeśli konto korzysta")).toBeVisible();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "cs");
    await expect.element(screen.getByText("Pokud lze u účtu " + email + " obnovit heslo,")).toBeVisible();
    await expect.element(screen.getByText("Odkaz neposíláme, pokud účet používá")).toBeVisible();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Jazyk panelu" }), "en");
    await expect.element(screen.getByText("If " + email + " can reset its password,")).toBeVisible();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls[0][1]?.body).toBe(JSON.stringify({ email }));
  });

  it("retranslates an already displayed missing monitor without refetching", async () => {
    const screen = await render(Harness, { view: "missing-monitor" });
    await expect.element(screen.getByText("Nie znaleziono monitora", { exact: true })).toBeVisible();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "cs");
    await expect.element(screen.getByText("Monitor nebyl nalezen", { exact: true })).toBeVisible();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Jazyk panelu" }), "en");
    await expect.element(screen.getByText("Monitor not found", { exact: true })).toBeVisible();
    expect(requests.filter(({ action, data }) => action === "getMonitors" && data?.tag === "missing")).toHaveLength(1);
  });

  it.each([
    ["pl", "Cykliczne", "Strefa czasowa", "Brak", "Brak (powtarzaj w UTC)", "Zaplanuj prace serwisowe"],
    ["cs", "Opakovaná", "Časové pásmo", "Žádné", "Žádné (opakovat podle UTC)", "Vytvořit údržbu"],
    ["en", "Recurring", "Timezone", "None", "None (repeat in UTC)", "Create Maintenance"],
  ])(
    "finds the visible UTC option in %s and submits a null timezone",
    async (locale, recurring, timezone, query, label, save) => {
      const screen = await render(Harness, { view: "maintenance" });
      await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), locale);
      await screen.getByRole("radio", { name: recurring }).click();
      const picker = screen.getByLabelText(timezone, { exact: true });
      await picker.click();
      await expect.element(page.getByText("Asia/Tokyo", { exact: true })).toBeInTheDocument();
      await userEvent.fill(document.querySelector<HTMLInputElement>('[data-slot="command-input"]')!, query);
      await expect.element(page.getByText("Asia/Tokyo", { exact: true })).not.toBeInTheDocument();
      await page.getByRole("option", { name: label, exact: true }).click();
      await expect.element(picker).toHaveTextContent(label);
      await userEvent.fill(document.querySelector<HTMLInputElement>("#title")!, "Test");
      await screen.getByRole("button", { name: save, exact: true }).click();
      expect(requests.find(({ action }) => action === "createMaintenance")?.data).toMatchObject({ timezone: null });
    },
  );

  it.each([
    ["pl", "Liczba monitorów: 2", "NIEDOSTĘPNY", "OGRANICZONA SPRAWNOŚĆ"],
    ["cs", "Počet monitorů: 2", "NEDOSTUPNÉ", "OMEZENÝ PROVOZ"],
  ])(
    "translates incident monitor impact and fallback in %s without changing user data",
    async (locale, label, impact, fallback) => {
      const screen = await render(Harness, { view: "incident-list" });
      await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), locale);
      await expect.element(screen.getByText("Save", { exact: true })).toBeVisible();
      await screen.getByText(label, { exact: true }).hover();
      await vi.waitFor(() => {
        const rows = Array.from(
          document.querySelector("[data-tooltip-content]")?.querySelectorAll(".text-sm") ?? [],
          (row) => row.textContent?.replace(/\s+/g, " ").trim(),
        );
        expect(rows).toEqual([`DOWN (${impact})`, `Delete (${fallback})`]);
      });
      expect(requests.filter(({ action }) => action === "getIncidents")).toHaveLength(1);
    },
  );

  it("uses the same translated status in the alert list and tooltip", async () => {
    const screen = await render(Harness, { view: "alert-list" });
    const text = "Warunek alertu: stan NIEDOSTĘPNY.";
    const description = screen.getByText(text, { exact: false });
    await expect.element(description).toBeVisible();
    await description.hover();
    await vi.waitFor(() => expect(document.querySelector("[data-tooltip-content]")?.textContent).toContain(text));
  });

  it.each([
    ["pl", "Warunek alertu: opóźnienie powyżej 250"],
    ["cs", "Upozornit, pokud odezva překročí 250"],
  ])("localizes saved latency values with surrounding whitespace in %s", async (locale, prefix) => {
    const screen = await render(Harness, { view: "alert-list" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), locale);
    const description = screen.getByText(prefix, { exact: false });
    await expect.element(description).toBeVisible();
    await description.hover();
    await vi.waitFor(() => expect(document.querySelector("[data-tooltip-content]")?.textContent).toContain(prefix));
  });

  it.each([
    ["pl", "Typ alertu", "Opóźnienie", "Próg błędów", "Próg poprawnych kontroli", "Warunek alertu: opóźnienie"],
    ["cs", "Typ upozornění", "ODEZVA", "Práh selhání", "Práh úspěchu", "Upozornit, pokud odezva"],
  ])(
    "keeps the latency preview localized while clearing either count in %s",
    async (locale, type, latency, failures, successes, prefix) => {
      const screen = await render(Harness, { view: "alert-editor" });
      await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), locale);
      await screen.getByLabelText(type, { exact: true }).click();
      await page.getByRole("option", { name: latency, exact: true }).click();
      const description = screen.getByText(prefix, { exact: false });
      for (const [label, value] of [
        [failures, "7"],
        [successes, "9"],
      ]) {
        const input = screen.getByLabelText(label, { exact: true });
        await input.fill("");
        await expect.element(description).toHaveTextContent("1000");
        await expect.element(description).not.toHaveTextContent("NaN");
        await input.fill(value);
        await expect.element(description).toHaveTextContent(value);
      }
    },
  );

  it("updates the status preview across languages and submits the original condition", async () => {
    const screen = await render(Harness, { view: "alert-editor" });
    const preview = screen.getByText("Warunek alertu:", { exact: false });
    await expect.element(preview).toHaveTextContent("stan NIEDOSTĘPNY.");
    await screen.getByLabelText("Wartość stanu", { exact: true }).click();
    await page.getByRole("option", { name: "OGRANICZONA SPRAWNOŚĆ", exact: true }).click();
    await expect.element(preview).toHaveTextContent("stan OGRANICZONA SPRAWNOŚĆ.");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "cs");
    await expect.element(screen.getByText("skončí stavem OMEZENÝ PROVOZ.", { exact: false })).toBeVisible();
    await screen.getByText("Vyberte monitory…", { exact: true }).click();
    await page.getByRole("option", { name: monitorName, exact: true }).click();
    await userEvent.keyboard("{Escape}");
    await screen.getByRole("button", { name: "Vytvořit upozornění", exact: true }).click();
    expect(requests.find(({ action }) => action === "createMonitorAlertConfig")?.data).toMatchObject({
      alert_for: "STATUS",
      alert_value: "DEGRADED",
      monitor_tags: ["safe-tag"],
    });
  });

  it.each([
    ["pl", "Nie masz uprawnień do wyświetlania kanałów powiadomień."],
    ["cs", "Nemáte oprávnění zobrazit kanály oznámení."],
  ])("localizes the notification channel permission notice in %s", async (locale, notice) => {
    const screen = await render(Harness, { view: "alert-editor" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), locale);
    await expect.element(screen.getByText(notice, { exact: true })).toBeInTheDocument();
    expect(requests.some(({ action }) => action === "getTriggers")).toBe(false);
  });

  it.each([
    [
      "pl",
      "Typ alertu",
      "Dostępność",
      "Próg poprawnych kontroli",
      "Warunek alertu:",
      "liczba ostatnich kontroli: 3 i 1",
    ],
    ["cs", "Typ upozornění", "DOSTUPNOST", "Práh úspěchu", "Upozornění se spustí", "počet posledních kontrol: 3 a 1"],
  ])(
    "keeps the uptime description localized while editing the threshold in %s",
    async (locale, type, uptime, threshold, prefix, defaultWindows) => {
      const screen = await render(Harness, { view: "alert-editor" });
      await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), locale);
      await screen.getByLabelText(type, { exact: true }).click();
      await page.getByRole("option", { name: uptime, exact: true }).click();
      const description = screen.getByText(prefix, { exact: false });
      await expect.element(description).toHaveTextContent("99%");
      await expect.element(description).toHaveTextContent(defaultWindows);
      for (const value of ["1.5", "-1", "2"]) {
        await screen.getByLabelText(threshold, { exact: true }).fill(value);
        await expect.element(description).toHaveTextContent(value);
      }
    },
  );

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

    async function renderGenerator() {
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
      await choose("Monitor", monitorName);
      const snippet = (label: string) =>
        (screen.getByLabelText(label, { exact: true }).element() as HTMLInputElement).value;
      const snippets = () => [snippet("HTML"), marked.parse(snippet("Markdown"), { async: false })];
      return { screen, choose, expectSnippets, snippets };
    }

    it("preserves the selected badge language when switching the panel language", async () => {
      const { screen, choose, expectSnippets } = await renderGenerator();
      await expectSnippets("status", "Status");
      await choose("Język", "angielski");
      await expectSnippets("status?locale=en", "Status");
      await choose("Język", "francuski");
      await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), "en");
      await expect.element(screen.getByLabelText("Language", { exact: true })).toHaveTextContent("French");
      await expectSnippets("status?locale=fr", "Statut");
    });

    it.each([
      ["Dostępność", "uptime", "Uptime"],
      ["Opóźnienie", "latency", "Latency"],
    ])("omits locale for %s and restores the pinned language on return", async (label, type, metric) => {
      const { choose, expectSnippets } = await renderGenerator();
      await choose("Język", "francuski");
      await choose("Typ odznaki", label);
      await expectSnippets(type, metric);
      await choose("Typ odznaki", "Stan");
      await expectSnippets("status?locale=fr", "Statut");
    });

    it("distinguishes choosing the current default explicitly from following it", async () => {
      publicDefault = "fr";
      const { screen, choose, expectSnippets } = await renderGenerator();
      await expectSnippets("status", "Statut");
      await choose("Język", "francuski");
      await expectSnippets("status?locale=fr", "Statut");
      publicDefault = "en";
      await screen.getByRole("button", { name: "Odśwież podgląd" }).click();
      await expectSnippets("status?locale=fr", "Statut");
      await choose("Język", "Domyślny język strony (angielski)");
      await expectSnippets("status", "Status");
    });

    it.each(["removed", "disabled"])("drops a pin when the locale is %s on refresh", async (change) => {
      const { screen, choose, expectSnippets } = await renderGenerator();
      await choose("Język", "francuski");
      await expectSnippets("status?locale=fr", "Statut");
      if (change === "removed") publicDefault = null;
      else frenchEnabled = false;
      await screen.getByRole("button", { name: "Odśwież podgląd" }).click();
      await expectSnippets("status", "Status");
    });

    it("shows failed settings refreshes and allows retry without losing the selection", async () => {
      const { screen, choose, expectSnippets } = await renderGenerator();
      await choose("Język", "francuski");
      await expectSnippets("status?locale=fr", "Statut");
      const image = screen.getByRole("img", { name: "Podgląd odznaki" });
      const previousImage = image.element();
      vi.mocked(fetch).mockResolvedValueOnce(new Response("{}", { status: 403 }));
      const refresh = screen.getByRole("button", { name: "Odśwież podgląd" });
      await refresh.click();
      await expect.element(screen.getByRole("alert")).toHaveTextContent("Nie udało się wczytać danych witryny");
      expect(image.element()).not.toBe(previousImage);
      await expectSnippets("status?locale=fr", "Statut");
      await refresh.click();
      await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
      await expectSnippets("status?locale=fr", "Statut");
    });

    it("uses the custom badge label and the public language in both snippets", async () => {
      const { screen, choose, expectSnippets, snippets } = await renderGenerator();
      await choose("Język", "francuski");
      const input = screen.getByLabelText("Własna etykieta", { exact: true });
      for (const label of ['  API "[EU]" & <CZ>  ', "   "]) {
        await input.fill(label);
        for (const html of snippets()) {
          const image = new DOMParser().parseFromString(html, "text/html").querySelector("img")!;
          expect(image.alt).toBe([label.trim(), "Statut"].filter(Boolean).join(" "));
          expect(new URL(image.src).searchParams.get("label")).toBe(label);
        }
      }
      await input.fill("");
      await expectSnippets("status?locale=fr", "Statut");
    });

    it("preserves punctuation in a public monitor name when pasted into HTML or Markdown", async () => {
      monitorName = 'API "North" ] [West] & <EU> *Český*';
      const { snippets } = await renderGenerator();
      expect(requests).toContainEqual({ action: "getMonitors", data: { status: "ACTIVE", is_hidden: "NO" } });
      for (const html of snippets()) {
        const parsed = new DOMParser().parseFromString(html, "text/html");
        const image = parsed.querySelector("img");
        expect(image?.alt).toBe(monitorName + " Status");
        expect(image?.src).toBe(location.origin + "/badge/safe-tag/status");
      }
    });
  });

  it.each([
    ["pl", "Format lokalny", "Data i godzina", "Tylko godzina"],
    ["cs", "Místní formát", "Datum a čas", "Pouze čas"],
    ["en", "Locale", "Date + Time", "Time Only"],
  ])("labels locale-dependent presets without promising AM/PM in %s", async (locale, label, dateTime, time) => {
    const screen = await render(Harness, { view: "internationalization" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Język panelu" }), locale);
    const dateTimeInput = screen.getByLabelText(dateTime, { exact: true });
    await dateTimeInput.fill("HH:mm");
    await screen.getByText(label + " (PPp)", { exact: true }).click();
    await expect.element(dateTimeInput).toHaveValue("PPp");
    await screen.getByText(label + " (p)", { exact: true }).click();
    await expect.element(screen.getByLabelText(time, { exact: true })).toHaveValue("p");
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
