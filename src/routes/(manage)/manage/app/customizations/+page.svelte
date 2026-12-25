<script lang="ts">
  import { getAdminI18n } from "$lib/admin-i18n/context";
  import { adminLocaleTag } from "$lib/admin-i18n/messages";
  const { t: adminT, locale, editorPhrases: adminEditorPhrases } = getAdminI18n();
  const editorLocale = $derived(EditorState.phrases.of($adminEditorPhrases));

  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Textarea } from "$lib/components/ui/textarea/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as Table from "$lib/components/ui/table/index.js";
  import * as Breadcrumb from "$lib/components/ui/breadcrumb/index.js";
  import * as Tooltip from "$lib/components/ui/tooltip/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import * as RadioGroup from "$lib/components/ui/radio-group/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import Loader from "@lucide/svelte/icons/loader";
  import Info from "@lucide/svelte/icons/info";
  import { toast } from "svelte-sonner";
  import { mode } from "mode-watcher";
  import constants from "$lib/global-constants";

  import { EditorState } from "@codemirror/state";
  import CodeMirror from "$lib/components/manage/CodeEditor.svelte";
  import { html } from "@codemirror/lang-html";
  import { css } from "@codemirror/lang-css";
  import { githubLight, githubDark } from "@uiw/codemirror-theme-github";
  import ColorPicker from "$lib/components/manage/ColorPicker.svelte";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import type { SiteAnnouncement, PageOrderingSettings } from "$lib/types/site.js";
  import ArrowUp from "@lucide/svelte/icons/arrow-up";
  import ArrowDown from "@lucide/svelte/icons/arrow-down";
  import GripVertical from "@lucide/svelte/icons/grip-vertical";
  import StatusBarCalendar from "$lib/components/StatusBarCalendar.svelte";
  import type { TimestampStatusCount } from "$lib/server/types/db";
  import {
    DEFAULT_STATUS_BAR_LAYOUT,
    ResolveStatusBarLayout,
    ResolveStatusBarStyle,
    type StatusBarLayout,
    type StatusBarStyle
  } from "$lib/statusBarLayout";
  import { selectedTimezone } from "$lib/stores/timezone";
  import { getStartOfDayAtTz } from "$lib/client/datetime";

  const canEditAdvancedSettings = $derived(CanEditAdvancedSettings(page.data.userPermissions));

  interface StatusColors {
    UP: string;
    DOWN: string;
    DEGRADED: string;
    MAINTENANCE: string;
    ACCENT: string;
    ACCENT_FOREGROUND: string;
  }

  interface FontConfig {
    cssSrc: string;
    family: string;
  }

  type AnnouncementForm = Omit<SiteAnnouncement, "reshowAfterInHours" | "ctaURL" | "ctaText"> & {
    reshowAfterInHours: string;
    ctaURL: string;
    ctaText: string;
  };

  // State
  let loading = $state(true);
  let savingFooter = $state(false);
  let savingColors = $state(false);
  let savingFont = $state(false);
  let savingCSS = $state(false);
  let savingTheme = $state(false);
  let savingAnnouncement = $state(false);
  let savingPageOrdering = $state(false);
  let savingBarLayout = $state(false);
  let loadingPages = $state(false);

  // Data
  let footerHTML = $state("");
  let defaultFooterHTML = $state("");
  let theme = $state<"light" | "dark" | "system">("system");
  let themeToggle = $state<"YES" | "NO">("YES");
  let colors = $state<StatusColors>({
    UP: "#67ab95",
    DOWN: "#ca3038",
    DEGRADED: "#e6ca61",
    MAINTENANCE: "#6679cc",
    ACCENT: "#f4f4f5",
    ACCENT_FOREGROUND: "#e96e2d"
  });
  let colorsDark = $state<StatusColors>({
    UP: "#67ab95",
    DOWN: "#ca3038",
    DEGRADED: "#e6ca61",
    MAINTENANCE: "#6679cc",
    ACCENT: "#27272a",
    ACCENT_FOREGROUND: "#e96e2d"
  });
  let font = $state<FontConfig>({
    cssSrc: "",
    family: ""
  });
  let customCSS = $state("");
  let announcement = $state<AnnouncementForm>({
    title: "",
    message: "",
    type: "INFO",
    reshowAfterInHours: "",
    cancellable: true,
    ctaURL: "",
    ctaText: ""
  });

  // Status bars
  let barLayout = $state<StatusBarLayout>(DEFAULT_STATUS_BAR_LAYOUT);
  let barStyle = $state<StatusBarStyle>("PARTIAL");

  // Page ordering
  interface PageItem {
    id: number;
    page_path: string;
    page_title: string;
    historyDays: { desktop: number; mobile: number };
    layoutStyle: string;
  }

  // Reads what the bar preview needs from a page's stored settings, with the same
  // defaults the status page uses when a page never saved them.
  // Values of the wrong type (e.g. from a hand-edited database) count as missing, so the
  // preview can never break this page.
  function readPreviewSettings(settingsJson: unknown): Pick<PageItem, "historyDays" | "layoutStyle"> {
    let settings: {
      monitor_status_history_days?: { desktop?: unknown; mobile?: unknown };
      monitor_layout_style?: unknown;
    } = {};
    try {
      const parsed = typeof settingsJson === "string" ? JSON.parse(settingsJson) : settingsJson;
      if (parsed && typeof parsed === "object") settings = parsed;
    } catch {
      // broken JSON: fall back to the defaults below
    }
    const days = settings.monitor_status_history_days;
    const dayCount = (value: unknown, fallback: number) =>
      typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
    return {
      historyDays: {
        desktop: dayCount(days?.desktop, constants.DEFAULT_STATUS_HISTORY_DAYS_DESKTOP),
        mobile: dayCount(days?.mobile, constants.DEFAULT_STATUS_HISTORY_DAYS_MOBILE)
      },
      layoutStyle:
        typeof settings.monitor_layout_style === "string"
          ? settings.monitor_layout_style
          : constants.DEFAULT_MONITOR_LAYOUT_STYLE
    };
  }
  let pageOrderingEnabled = $state(false);
  let orderedPageIds = $state<number[]>([]);
  let allPages = $state<PageItem[]>([]);
  let displayPages = $derived.by(() => {
    if (orderedPageIds.length === 0) {
      return allPages;
    }
    const ordered: PageItem[] = [];
    for (const id of orderedPageIds) {
      const page = allPages.find((p) => p.id === id);
      if (page) ordered.push(page);
    }
    // Append pages not in the order list (newly added)
    for (const page of allPages) {
      if (!orderedPageIds.includes(page.id)) {
        ordered.push(page);
      }
    }
    return ordered;
  });

  // Status bar preview
  // The preview uses the number of days of a real page, so it looks like the status page.
  // The days live in each page's settings (Manage → Pages), separately for desktop and mobile.
  let barPreviewPageId = $state<number | null>(null);
  let barPreviewDevice = $state<"desktop" | "mobile">("desktop");

  let barPreviewPage = $derived(allPages.find((p) => p.id === barPreviewPageId) ?? allPages[0] ?? null);
  // The status page loads at most 90 days (MAX_DAYS in dashboard-apis/monitor-bars), whatever a page sets
  const STATUS_PAGE_MAX_DAYS = 90;
  let barPreviewDays = $derived(
    Math.min(
      STATUS_PAGE_MAX_DAYS,
      barPreviewPage?.historyDays[barPreviewDevice] ??
        (barPreviewDevice === "mobile"
          ? constants.DEFAULT_STATUS_HISTORY_DAYS_MOBILE
          : constants.DEFAULT_STATUS_HISTORY_DAYS_DESKTOP)
    )
  );

  // Compact layouts show no daily bars; the default grid puts two monitors side by side from md up
  let barPreviewLayoutStyle = $derived(barPreviewPage?.layoutStyle ?? constants.DEFAULT_MONITOR_LAYOUT_STYLE);
  let barPreviewIsCompact = $derived(
    barPreviewLayoutStyle === "compact-list" || barPreviewLayoutStyle === "compact-grid"
  );
  let barPreviewWidthClass = $derived(
    barPreviewDevice === "mobile"
      ? "max-w-[360px]"
      : barPreviewLayoutStyle === "default-grid"
        ? "max-w-lg"
        : "max-w-5xl"
  );

  // Made-up history for the preview: mostly up, with one degraded, one down and one
  // maintenance day near the end (so they show up even with few days) and no data
  // for the oldest days, like on a fresh install.
  const previewDate = $derived(
    new Intl.DateTimeFormat(adminLocaleTag($locale), {
      dateStyle: "medium",
      timeZone: $selectedTimezone
    })
  );

  let barPreviewData: TimestampStatusCount[] = $derived.by(() => {
    // Noon of today in the time zone the tooltip uses, so every sample day keeps
    // its date, also across a daylight saving change
    const today = getStartOfDayAtTz($selectedTimezone) + 12 * 3600;
    const days = barPreviewDays;
    const noDataDays = Math.floor(days * 0.15);
    return Array.from({ length: days }, (_, i) => {
      const daysAgo = days - 1 - i;
      const day = {
        ts: today - daysAgo * 86400,
        countOfUp: 1440,
        countOfDown: 0,
        countOfDegraded: 0,
        countOfMaintenance: 0,
        avgLatency: 0,
        latencyCount: 0,
        maxLatency: 0,
        minLatency: 0
      };
      if (i < noDataDays) day.countOfUp = 0;
      else if (daysAgo === 3) [day.countOfUp, day.countOfMaintenance] = [1320, 120];
      else if (daysAgo === 9) [day.countOfUp, day.countOfDown] = [1100, 340];
      else if (daysAgo === 17) [day.countOfUp, day.countOfDegraded] = [1300, 140];
      return day;
    });
  });

  async function fetchSettings() {
    loading = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getAllSiteData" })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        if (result.footerHTML) {
          footerHTML = result.footerHTML;
        }
        if (result.colors) {
          colors = {
            UP: result.colors.UP || "#67ab95",
            DOWN: result.colors.DOWN || "#ca3038",
            DEGRADED: result.colors.DEGRADED || "#e6ca61",
            MAINTENANCE: result.colors.MAINTENANCE || "#6679cc",
            ACCENT: result.colors.ACCENT || "#f4f4f5",
            ACCENT_FOREGROUND: result.colors.ACCENT_FOREGROUND || result.colors.ACCENT || "#e96e2d"
          };
        }
        if (result.colorsDark) {
          colorsDark = {
            UP: result.colorsDark.UP || colors.UP,
            DOWN: result.colorsDark.DOWN || colors.DOWN,
            DEGRADED: result.colorsDark.DEGRADED || colors.DEGRADED,
            MAINTENANCE: result.colorsDark.MAINTENANCE || colors.MAINTENANCE,
            ACCENT: result.colorsDark.ACCENT || "#27272a",
            ACCENT_FOREGROUND:
              result.colorsDark.ACCENT_FOREGROUND || result.colorsDark.ACCENT || colors.ACCENT_FOREGROUND
          };
        } else {
          colorsDark = { ...colors, ACCENT: "#27272a" };
        }
        if (result.font) {
          font = {
            cssSrc: result.font.cssSrc || "",
            family: result.font.family || ""
          };
        }
        if (result.customCSS) {
          customCSS = result.customCSS;
        }
        if (result.theme) {
          theme = result.theme as "light" | "dark" | "system";
        }
        if (result.themeToggle) {
          themeToggle = result.themeToggle as "YES" | "NO";
        }
        if (result.announcement) {
          announcement = {
            title: result.announcement.title || "",
            message: result.announcement.message || "",
            type: result.announcement.type || "INFO",
            reshowAfterInHours:
              result.announcement.reshowAfterInHours === null || result.announcement.reshowAfterInHours === undefined
                ? ""
                : String(result.announcement.reshowAfterInHours),
            cancellable: result.announcement.cancellable ?? true,
            ctaURL: result.announcement.ctaURL || "",
            ctaText: result.announcement.ctaText || ""
          };
        }
        barLayout = ResolveStatusBarLayout(result.barLayout);
        barStyle = ResolveStatusBarStyle(result.barStyle);
        if (result.pageOrderingSettings) {
          pageOrderingEnabled = result.pageOrderingSettings.enabled ?? false;
          orderedPageIds = result.pageOrderingSettings.order ?? [];
        }
      }
      // Set default footer HTML
      defaultFooterHTML = `<div class="container relative mt-4 max-w-[655px]">
  <div class="flex flex-col items-center gap-4 px-8 md:flex-row md:gap-2 md:px-0">
    <p class="text-center text-sm leading-loose text-muted-foreground">
      Made using 
      <a href="https://github.com/rajnandan1/kener" target="_blank" class="font-medium underline underline-offset-4">
        Kener
      </a>
      an open source status page system built with Svelte and TailwindCSS.
    </p>
  </div>
</div>`;
    } catch (e) {
      toast.error($adminT("Failed to load settings"));
    } finally {
      loading = false;
    }
  }

  // Save functions for each section
  async function saveFooter() {
    savingFooter = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { footerHTML }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Footer saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save footer"));
    } finally {
      savingFooter = false;
    }
  }

  async function saveColors() {
    savingColors = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { colors: JSON.stringify(colors), colorsDark: JSON.stringify(colorsDark) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Status colors saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save colors"));
    } finally {
      savingColors = false;
    }
  }

  async function saveBarLayout() {
    savingBarLayout = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { barLayout, barStyle }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Status bar settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save status bar settings"));
    } finally {
      savingBarLayout = false;
    }
  }

  async function saveFont() {
    savingFont = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { font: JSON.stringify(font) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Font settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save font settings"));
    } finally {
      savingFont = false;
    }
  }

  async function saveCustomCSS() {
    savingCSS = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { customCSS }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Custom CSS saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save custom CSS"));
    } finally {
      savingCSS = false;
    }
  }

  async function saveTheme() {
    savingTheme = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { theme, themeToggle }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Theme settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save theme settings"));
    } finally {
      savingTheme = false;
    }
  }

  async function saveAnnouncement() {
    savingAnnouncement = true;
    try {
      const rawReshow = announcement.reshowAfterInHours;
      const parsedReshow = rawReshow == null ? "" : String(rawReshow).trim();
      const reshowAfterInHours = parsedReshow.length === 0 ? null : Math.max(0, Number(parsedReshow));

      const payload: SiteAnnouncement = {
        title: announcement.title.trim(),
        message: announcement.message.trim(),
        type: announcement.type,
        reshowAfterInHours: Number.isFinite(reshowAfterInHours as number) ? reshowAfterInHours : null,
        cancellable: announcement.cancellable,
        ctaURL: announcement.ctaURL.trim() ? announcement.ctaURL.trim() : null,
        ctaText: announcement.ctaText.trim() ? announcement.ctaText.trim() : null
      };

      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { announcement: JSON.stringify(payload) }
        })
      });

      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        announcement.reshowAfterInHours = reshowAfterInHours == null ? "" : String(reshowAfterInHours);
        toast.success($adminT("Announcement settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save announcement settings"));
    } finally {
      savingAnnouncement = false;
    }
  }

  async function fetchPages() {
    loadingPages = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getPages" })
      });
      const result = await response.json();
      if (Array.isArray(result)) {
        allPages = result.map(
          (p: { id: number; page_path: string; page_title: string; page_settings_json?: unknown }) => ({
            id: p.id,
            page_path: p.page_path,
            page_title: p.page_title,
            ...readPreviewSettings(p.page_settings_json)
          })
        );
      }
    } catch {
      // silently fail
    } finally {
      loadingPages = false;
    }
  }

  async function savePageOrdering() {
    savingPageOrdering = true;
    try {
      const payload: PageOrderingSettings = {
        enabled: pageOrderingEnabled,
        order: displayPages.map((p) => p.id)
      };

      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { pageOrderingSettings: JSON.stringify(payload) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        orderedPageIds = displayPages.map((p) => p.id);
        toast.success($adminT("Page ordering saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save page ordering"));
    } finally {
      savingPageOrdering = false;
    }
  }

  function movePageUp(index: number) {
    if (index <= 0) return;
    const pages = displayPages.map((p) => p.id);
    [pages[index - 1], pages[index]] = [pages[index], pages[index - 1]];
    orderedPageIds = pages;
  }

  function movePageDown(index: number) {
    const pages = displayPages.map((p) => p.id);
    if (index >= pages.length - 1) return;
    [pages[index], pages[index + 1]] = [pages[index + 1], pages[index]];
    orderedPageIds = pages;
  }

  function resetFooter() {
    footerHTML = defaultFooterHTML;
  }

  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { CanEditAdvancedSettings } from "$lib/allPerms.js";
  import { Spinner } from "$lib/components/ui/spinner";

  // Initialize on mount
  onMount(() => {
    fetchSettings();
    fetchPages();
  });
</script>

<div class="flex w-full flex-col gap-6 overflow-hidden">
  {#if loading}
    <div class="flex items-center justify-center py-12">
      <Spinner class="h-6 w-6" />
    </div>
  {:else}
    <!-- Footer HTML Section -->
    <Card.Root>
      <Card.Header class="border-b">
        <Card.Title>{$adminT("Site Footer")}</Card.Title>
        <Card.Description>
          {$adminT("Add links and text with HTML. Saving the footer requires settings.write and advanced.write.")}
        </Card.Description>
      </Card.Header>
      <Card.Content class="pt-6">
        <div class="w-full">
          <div class="overflow-hidden rounded-md border">
            <CodeMirror
              extensions={[editorLocale]}
              bind:value={footerHTML}
              lang={html()}
              theme={mode.current === "dark" ? githubDark : githubLight}
              styles={{
                "&": {
                  width: "100%",
                  maxWidth: "100%",
                  height: "320px"
                }
              }}
            />
          </div>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-between border-t pt-6">
        <Button variant="outline" onclick={resetFooter} disabled={!canEditAdvancedSettings}
          >{$adminT("Reset to Default")}</Button
        >
        <Button onclick={saveFooter} disabled={savingFooter || !canEditAdvancedSettings}>
          {#if savingFooter}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Save Footer")}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Status Colors Section -->
    <Card.Root>
      <Card.Header class="border-b">
        <Card.Title>{$adminT("Status Colors")}</Card.Title>
        <Card.Description
          >{$adminT(
            "Customize the colors used to represent different monitor statuses. Set separate colors for light and dark themes."
          )}</Card.Description
        >
      </Card.Header>
      <Card.Content class="pt-6">
        <div class="ktable rounded-lg border">
          <Table.Root>
            <Table.Header>
              <Table.Row>
                <Table.Head>{$adminT("Name")}</Table.Head>
                <Table.Head>{$adminT("Light")}</Table.Head>
                <Table.Head>{$adminT("Dark")}</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              <Table.Row>
                <Table.Cell class="font-medium">{$adminT(String(constants.UP ?? ""))}</Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colors.UP}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colorsDark.UP}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
              </Table.Row>
              <Table.Row>
                <Table.Cell class="font-medium">{$adminT(String(constants.DEGRADED ?? ""))}</Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colors.DEGRADED}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colorsDark.DEGRADED}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
              </Table.Row>
              <Table.Row>
                <Table.Cell class="font-medium">{$adminT(String(constants.DOWN ?? ""))}</Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colors.DOWN}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colorsDark.DOWN}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
              </Table.Row>
              <Table.Row>
                <Table.Cell class="font-medium">{$adminT(String(constants.MAINTENANCE ?? ""))}</Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colors.MAINTENANCE}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colorsDark.MAINTENANCE}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
              </Table.Row>
              <Table.Row>
                <Table.Cell class="font-medium">{$adminT("Accent")}</Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colors.ACCENT}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colorsDark.ACCENT}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
              </Table.Row>
              <Table.Row>
                <Table.Cell class="font-medium">{$adminT("Accent Foreground")}</Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colors.ACCENT_FOREGROUND}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
                <Table.Cell>
                  <ColorPicker
                    bind:hex={colorsDark.ACCENT_FOREGROUND}
                    position="responsive"
                    isAlpha={false}
                    isDark={mode.current === "dark"}
                    --input-size="16px"
                    isTextInput={true}
                    label=""
                  />
                </Table.Cell>
              </Table.Row>
            </Table.Body>
          </Table.Root>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end border-t pt-6">
        <Button onclick={saveColors} disabled={savingColors}>
          {#if savingColors}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Save Colors")}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Status Bars Section -->
    <Card.Root>
      <Card.Header class="border-b">
        <Card.Title>{$adminT("Status Bars")}</Card.Title>
        <Card.Description
          >{$adminT("Choose how the daily uptime bars of each monitor look on the status page.")}</Card.Description
        >
      </Card.Header>
      <Card.Content class="space-y-6 pt-6">
        <div class="space-y-3">
          <Label id="bar-layout-label">{$adminT("Bar Layout")}</Label>
          <RadioGroup.Root bind:value={barLayout} aria-labelledby="bar-layout-label" class="flex flex-col gap-3">
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="JOINED" id="bar-layout-joined" />
              <Label for="bar-layout-joined" class="cursor-pointer font-normal">
                {$adminT("Joined")}
                <span class="text-muted-foreground">{$adminT("– the days form one continuous strip")}</span>
              </Label>
            </div>
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="SEPARATED" id="bar-layout-separated" />
              <Label for="bar-layout-separated" class="cursor-pointer font-normal">
                {$adminT("Separated")}
                <span class="text-muted-foreground">{$adminT("– every day is its own bar with a small gap")}</span>
              </Label>
            </div>
          </RadioGroup.Root>
          <p class="text-muted-foreground text-xs">
            {$adminT(
              "Applies to the status page, monitor pages and embeds. On small screens the gap between separated bars shrinks automatically."
            )}
          </p>
        </div>

        <div class="space-y-3">
          <Label id="bar-style-label">{$adminT("Bar Color")}</Label>
          <RadioGroup.Root bind:value={barStyle} aria-labelledby="bar-style-label" class="flex flex-col gap-3">
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="PARTIAL" id="bar-style-partial" />
              <Label for="bar-style-partial" class="cursor-pointer font-normal">
                {$adminT("Share of the day")}
                <span class="text-muted-foreground">{$adminT("– each status fills its share of the bar")}</span>
              </Label>
            </div>
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="FULL" id="bar-style-full" />
              <Label for="bar-style-full" class="cursor-pointer font-normal">
                {$adminT("Worst status of the day")}
                <span class="text-muted-foreground">{$adminT("– a short outage colors the whole bar")}</span>
              </Label>
            </div>
          </RadioGroup.Root>
        </div>

        <div class="space-y-3">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <Label>{$adminT("Preview")}</Label>
            <div class="flex flex-wrap items-center gap-2">
              {#if allPages.length > 1}
                <Select.Root
                  type="single"
                  value={barPreviewPage ? String(barPreviewPage.id) : undefined}
                  onValueChange={(v) => (barPreviewPageId = Number(v))}
                >
                  <Select.Trigger class="w-48" aria-label={$adminT("Page for the preview")}>
                    <span class="truncate">{barPreviewPage?.page_title ?? $adminT("Page")}</span>
                  </Select.Trigger>
                  <Select.Content>
                    {#each allPages as p (p.id)}
                      <Select.Item value={String(p.id)}>{p.page_title}</Select.Item>
                    {/each}
                  </Select.Content>
                </Select.Root>
              {/if}
              <div class="flex rounded-md border p-0.5">
                <Button
                  size="sm"
                  variant={barPreviewDevice === "desktop" ? "secondary" : "ghost"}
                  aria-pressed={barPreviewDevice === "desktop"}
                  class="h-7"
                  onclick={() => (barPreviewDevice = "desktop")}
                >
                  {$adminT("Desktop")}
                </Button>
                <Button
                  size="sm"
                  variant={barPreviewDevice === "mobile" ? "secondary" : "ghost"}
                  aria-pressed={barPreviewDevice === "mobile"}
                  class="h-7"
                  onclick={() => (barPreviewDevice = "mobile")}
                >
                  {$adminT("Mobile")}
                </Button>
              </div>
            </div>
          </div>
          {#if barPreviewIsCompact}
            <p class="text-muted-foreground text-xs">
              {$adminT(
                "“{page}” uses a compact monitor layout, which shows no daily bars. The preview shows how they look on pages with a list or grid layout.",
                { page: barPreviewPage?.page_title ?? $adminT("Page") }
              )}
            </p>
          {/if}
          <!-- Limit the width to roughly what one monitor gets on the status page (or a phone), so the bars get the same size -->
          <div class="mx-auto w-full rounded-lg border px-4 py-3 {barPreviewWidthClass}">
            <StatusBarCalendar
              data={barPreviewData}
              monitorTag="preview"
              previewLabels={{
                label: $adminT("Status calendar showing {days}-day uptime data", { days: barPreviewData.length }),
                status: $adminT,
                date: (timestamp) => previewDate.format(timestamp * 1000)
              }}
              layout={barLayout}
              {barStyle}
              barHeight={40}
              disableClick
            />
          </div>
          <p class="text-muted-foreground text-xs">
            {$adminT(
              "{scope} · {device} · Days shown: {days} (maximum: {max}). Change the number of days in Manage → Pages. The width approximates the monitor layout. The preview uses sample data.",
              {
                scope: barPreviewPage
                  ? $adminT("Page “{page}”", { page: barPreviewPage.page_title })
                  : $adminT("Default page settings"),
                device: barPreviewDevice === "desktop" ? $adminT("Desktop") : $adminT("Mobile"),
                days: barPreviewDays,
                max: STATUS_PAGE_MAX_DAYS
              }
            )}
          </p>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end border-t pt-6">
        <Button onclick={saveBarLayout} disabled={savingBarLayout}>
          {#if savingBarLayout}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Save Status Bars")}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Font Section -->
    <Card.Root>
      <Card.Header class="border-b">
        <Card.Title class="flex items-center gap-2">
          {$adminT("Font")}
          <Tooltip.Root>
            <Tooltip.Trigger aria-label={$adminT("Font")}>
              <Info class="text-muted-foreground h-4 w-4" />
            </Tooltip.Trigger>
            <Tooltip.Content class="max-w-xs">
              <p>{$adminT("Use Google Fonts or Bunny Fonts here. For self-hosted fonts, use Custom CSS.")}</p>
            </Tooltip.Content>
          </Tooltip.Root>
        </Card.Title>
        <Card.Description>{$adminT("Customize the font used throughout your status page.")}</Card.Description>
      </Card.Header>
      <Card.Content class="pt-6">
        <div class="grid gap-4 md:grid-cols-2">
          <div>
            <Label for="font-url">{$adminT("Font CSS URL")}</Label>
            <Input
              bind:value={font.cssSrc}
              type="text"
              id="font-url"
              placeholder="https://fonts.bunny.net/css?family=lato:400,700&display=swap"
              class="mt-1"
            />
            <p class="text-muted-foreground mt-1 text-xs">
              {$adminT("Use an HTTPS URL from fonts.bunny.net or fonts.googleapis.com.")}
            </p>
          </div>
          <div>
            <Label for="font-family">{$adminT("Font Family Name")}</Label>
            <Input bind:value={font.family} type="text" id="font-family" placeholder={$adminT("Lato")} class="mt-1" />
            <p class="text-muted-foreground mt-1 text-xs">
              {$adminT("Use letters, numbers, spaces, hyphens, and underscores only.")}
            </p>
          </div>
        </div>

        <p class="text-muted-foreground mt-4 text-sm">
          {$adminT("Want to upload and use custom fonts? Read more about it in the")}
          <a
            href="https://kener.ing/docs/v4/guides/custom-fonts"
            target="_blank"
            class="text-foreground underline underline-offset-4"
          >
            {$adminT("documentation (in documentation)")}
          </a>.
        </p>
      </Card.Content>
      <Card.Footer class="flex justify-end border-t pt-6">
        <Button onclick={saveFont} disabled={savingFont}>
          {#if savingFont}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Save Font")}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Theme Configuration Section -->
    <Card.Root>
      <Card.Header class="border-b">
        <Card.Title>{$adminT("Theme")}</Card.Title>
        <Card.Description
          >{$adminT("Configure the default theme and user preferences for your status page.")}</Card.Description
        >
      </Card.Header>
      <Card.Content class="space-y-6 pt-6">
        <div class="space-y-3">
          <Label>{$adminT("Default Theme")}</Label>
          <RadioGroup.Root bind:value={theme} class="flex flex-col gap-3">
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="light" id="theme-light" />
              <Label for="theme-light" class="cursor-pointer font-normal">{$adminT("Light")}</Label>
            </div>
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="dark" id="theme-dark" />
              <Label for="theme-dark" class="cursor-pointer font-normal">{$adminT("Dark")}</Label>
            </div>
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="system" id="theme-system" />
              <Label for="theme-system" class="cursor-pointer font-normal">{$adminT("System")}</Label>
            </div>
          </RadioGroup.Root>
          <p class="text-muted-foreground text-xs">
            {$adminT("The theme that will be used by default when users visit your status page.")}
          </p>
        </div>

        <div class="flex items-start space-x-3 rounded-lg border p-4">
          <Checkbox
            id="theme-toggle"
            checked={themeToggle === "YES"}
            onCheckedChange={(checked) => (themeToggle = checked ? "YES" : "NO")}
          />
          <div class="space-y-1">
            <Label for="theme-toggle" class="cursor-pointer">{$adminT("Allow users to toggle theme")}</Label>
            <p class="text-muted-foreground text-sm">
              {$adminT("When enabled, users can switch between light and dark themes using a toggle button.")}
            </p>
          </div>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end border-t pt-6">
        <Button onclick={saveTheme} disabled={savingTheme}>
          {#if savingTheme}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Save Theme")}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Announcement Section -->
    <Card.Root>
      <Card.Header class="border-b">
        <Card.Title>{$adminT("Announcement")}</Card.Title>
        <Card.Description
          >{$adminT(
            "Show a message to visitors. Saving announcements requires settings.write and advanced.write."
          )}</Card.Description
        >
      </Card.Header>
      <Card.Content class="space-y-4 pt-6">
        <div class="grid gap-4 md:grid-cols-2">
          <div class="space-y-2">
            <Label for="announcement-title">{$adminT("Title")}</Label>
            <Input
              id="announcement-title"
              bind:value={announcement.title}
              placeholder={$adminT("Scheduled Maintenance")}
            />
          </div>
          <div class="space-y-2">
            <Label for="announcement-type">{$adminT("Type")}</Label>
            <Select.Root
              type="single"
              value={announcement.type}
              onValueChange={(v: string | undefined) => v && (announcement.type = v as "INFO" | "WARNING" | "ERROR")}
            >
              <Select.Trigger id="announcement-type" class="w-full"
                >{$adminT(String(announcement.type ?? ""))}</Select.Trigger
              >
              <Select.Content>
                <Select.Item value="INFO">{$adminT("INFO")}</Select.Item>
                <Select.Item value="WARNING">{$adminT("WARNING")}</Select.Item>
                <Select.Item value="ERROR">{$adminT("ERROR")}</Select.Item>
              </Select.Content>
            </Select.Root>
          </div>
        </div>

        <div class="space-y-2">
          <Label for="announcement-message">{$adminT("Message")}</Label>
          <Textarea
            id="announcement-message"
            bind:value={announcement.message}
            placeholder={$adminT("We are currently performing infrastructure upgrades.")}
            rows={4}
          />
        </div>

        <div class="grid gap-4 md:grid-cols-3">
          <div class="space-y-2">
            <Label for="announcement-reshow">{$adminT("Reshow After (hours)")}</Label>
            <Input
              id="announcement-reshow"
              type="number"
              min="0"
              bind:value={announcement.reshowAfterInHours}
              placeholder={$adminT("Leave empty to never reshow automatically")}
            />
            <p class="text-muted-foreground text-xs">{$adminT("Leave empty for null.")}</p>
          </div>
          <div class="space-y-2">
            <Label for="announcement-cta">{$adminT("CTA URL (optional)")}</Label>
            <Input
              id="announcement-cta-url"
              bind:value={announcement.ctaURL}
              placeholder="https://status.example.com/incident/123"
            />
          </div>
          <div class="space-y-2">
            <Label for="announcement-cta-text">{$adminT("CTA Text (optional)")}</Label>
            <Input id="announcement-cta-text" bind:value={announcement.ctaText} placeholder={$adminT("Learn more")} />
          </div>
        </div>

        <div class="flex items-start space-x-3 rounded-lg border p-4">
          <Checkbox
            id="announcement-cancellable"
            checked={announcement.cancellable}
            onCheckedChange={(checked) => (announcement.cancellable = checked === true)}
          />
          <div class="space-y-1">
            <Label for="announcement-cancellable" class="cursor-pointer">{$adminT("Cancellable")}</Label>
            <p class="text-muted-foreground text-sm">{$adminT("Allow users to dismiss the announcement.")}</p>
          </div>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end border-t pt-6">
        <Button onclick={saveAnnouncement} disabled={savingAnnouncement || !canEditAdvancedSettings}>
          {#if savingAnnouncement}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Save Announcement")}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Page Ordering Section -->
    <Card.Root>
      <Card.Header class="border-b">
        <Card.Title>{$adminT("Page Ordering")}</Card.Title>
        <Card.Description>
          {$adminT(
            "Control the display order of pages in the page switcher. New pages will appear at the end of the list."
          )}
        </Card.Description>
      </Card.Header>
      <Card.Content class="space-y-4 pt-6">
        <div class="flex items-start space-x-3 rounded-lg border p-4">
          <Checkbox
            id="page-ordering-enabled"
            checked={pageOrderingEnabled}
            onCheckedChange={(checked) => (pageOrderingEnabled = checked === true)}
          />
          <div class="space-y-1">
            <Label for="page-ordering-enabled" class="cursor-pointer">{$adminT("Enable custom page ordering")}</Label>
            <p class="text-muted-foreground text-sm">
              {$adminT(
                "When enabled, pages will be displayed in the order below instead of the default creation order."
              )}
            </p>
          </div>
        </div>

        {#if loadingPages}
          <div class="flex items-center justify-center py-6">
            <Spinner class="h-5 w-5" />
          </div>
        {:else if allPages.length === 0}
          <p class="text-muted-foreground py-4 text-center text-sm">{$adminT("No pages found.")}</p>
        {:else}
          <div class="rounded-lg border">
            {#each displayPages as page, index (page.id)}
              <div
                class="flex items-center justify-between px-4 py-3 {index < displayPages.length - 1 ? 'border-b' : ''}"
              >
                <div class="flex items-center gap-3">
                  <GripVertical class="text-muted-foreground h-4 w-4 shrink-0" />
                  <div>
                    <p class="text-sm font-medium">{page.page_title}</p>
                    <p class="text-muted-foreground text-xs">/{page.page_path || ""}</p>
                  </div>
                </div>
                {#if pageOrderingEnabled}
                  <div class="flex items-center gap-1">
                    <Button
                      aria-label={$adminT("Move page up")}
                      variant="ghost"
                      size="icon"
                      class="h-8 w-8"
                      disabled={index === 0}
                      onclick={() => movePageUp(index)}
                    >
                      <ArrowUp class="h-4 w-4" />
                    </Button>
                    <Button
                      aria-label={$adminT("Move page down")}
                      variant="ghost"
                      size="icon"
                      class="h-8 w-8"
                      disabled={index === displayPages.length - 1}
                      onclick={() => movePageDown(index)}
                    >
                      <ArrowDown class="h-4 w-4" />
                    </Button>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </Card.Content>
      <Card.Footer class="flex justify-end border-t pt-6">
        <Button onclick={savePageOrdering} disabled={savingPageOrdering || loadingPages}>
          {#if savingPageOrdering}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Save Page Ordering")}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Custom CSS Section -->
    <Card.Root>
      <Card.Header class="border-b">
        <Card.Title>{$adminT("Custom CSS")}</Card.Title>
        <Card.Description>
          {$adminT(
            "Add custom CSS to further customize the appearance of your status page. Do not include <style> tags. Learn more in the"
          )}
          <a
            href="https://kener.ing/docs/v4/guides/custom-js-css-guide"
            target="_blank"
            class="text-foreground underline underline-offset-4"
          >
            {$adminT("documentation (in documentation)")}
          </a>.
        </Card.Description>
      </Card.Header>
      <Card.Content class="pt-6">
        <div class="w-full">
          <div class="overflow-hidden rounded-md border">
            <CodeMirror
              extensions={[editorLocale]}
              bind:value={customCSS}
              lang={css()}
              theme={mode.current === "dark" ? githubDark : githubLight}
              styles={{
                "&": {
                  width: "100%",
                  maxWidth: "100%",
                  height: "320px"
                }
              }}
            />
          </div>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end border-t pt-6">
        <Button onclick={saveCustomCSS} disabled={savingCSS}>
          {#if savingCSS}
            <Loader class="h-4 w-4 animate-spin" />
          {/if}
          {$adminT("Save Custom CSS")}
        </Button>
      </Card.Footer>
    </Card.Root>
  {/if}
</div>
