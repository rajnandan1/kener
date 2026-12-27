<script lang="ts">
  import { getAdminI18n } from "$lib/admin-i18n/context";
  const { t: adminT, locale: adminLocale } = getAdminI18n();

  import { onMount } from "svelte";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import { Spinner } from "$lib/components/ui/spinner/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import CopyButton from "$lib/components/CopyButton.svelte";
  import ColorPicker from "$lib/components/manage/ColorPicker.svelte";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import type { MonitorRecord } from "$lib/server/types/db.js";
  import { BADGE_STYLES, type BadgeStyle } from "$lib/global-constants.js";
  import type { SiteDataTransformed } from "$lib/server/controllers/siteDataController";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { availableLocalesList, translateForLocale } from "$lib/stores/i18n";
  // Monitors state
  let monitors = $state<MonitorRecord[]>([]);
  let defaultLocale = $state("en");
  let activatedLocales = $state<{ code: string; name: string }[]>([]);
  let loading = $state(true);

  const languageNames = $derived(new Intl.DisplayNames([$adminLocale], { type: "language" }));
  function displayLanguage(code: string): string {
    const language = activatedLocales.find((item) => item.code === code) ?? { code, name: code };
    try {
      const normalized = code === "dk" ? "da" : code;
      const name = languageNames.of(normalized);
      return name && name.toLowerCase() !== normalized.toLowerCase() ? name : language.name;
    } catch {
      return language.name;
    }
  }

  // Badge configuration
  let badgeConfig = $state({
    tag: "",
    badgeType: "status" as "status" | "uptime" | "latency",
    sinceLast: 7776000, // 90 days in seconds
    hideDuration: false,
    label: "",
    labelColor: "#555",
    color: "#0079FF",
    style: "flat" as BadgeStyle,
    metric: "average" as "average" | "maximum" | "minimum",
    locale: ""
  });

  // An empty selection follows the site. A named language always belongs in the URL,
  // even when it happens to be the default today.
  const followSite = "site-default";
  const statusLocale = $derived(badgeConfig.locale || defaultLocale);
  const defaultLabel = $derived(
    $adminT("Site default ({language})", {
      language: displayLanguage(defaultLocale)
    })
  );

  // Preview state
  let previewKey = $state(0);

  // Duration presets in seconds
  const durationPresets = [
    { label: "1 Hour", value: 3600 },
    { label: "24 Hours", value: 86400 },
    { label: "7 Days", value: 604800 },
    { label: "30 Days", value: 2592000 },
    { label: "90 Days", value: 7776000 }
  ];

  // Build the badge URL
  const badgeUrl = $derived.by(() => {
    if (!badgeConfig.tag) return "";

    const baseUrl =
      `${protocol}//${domain}` + clientResolver(resolve, `/badge/${badgeConfig.tag}/${badgeConfig.badgeType}`);
    const params = new URLSearchParams();

    // sinceLast and hideDuration only apply to uptime/latency badges
    if (badgeConfig.badgeType !== "status") {
      if (badgeConfig.sinceLast !== 7776000) {
        params.set("sinceLast", badgeConfig.sinceLast.toString());
      }
      if (badgeConfig.hideDuration) {
        params.set("hideDuration", "true");
      }
    }
    if (badgeConfig.badgeType === "latency" && badgeConfig.metric !== "average") {
      params.set("metric", badgeConfig.metric);
    }
    if (badgeConfig.label) {
      params.set("label", badgeConfig.label);
    }
    if (badgeConfig.labelColor && badgeConfig.labelColor !== "#555") {
      params.set("labelColor", badgeConfig.labelColor.replace("#", ""));
    }
    if (badgeConfig.color && badgeConfig.color !== "#0079FF") {
      params.set("color", badgeConfig.color.replace("#", ""));
    }
    if (badgeConfig.style !== "flat") {
      params.set("style", badgeConfig.style);
    }
    if (badgeConfig.badgeType === "status" && badgeConfig.locale) {
      params.set("locale", badgeConfig.locale);
    }

    const queryString = params.toString();
    return queryString ? `${baseUrl}?${queryString}` : baseUrl;
  });

  // Only status badges accept a locale. The other endpoints use fixed metric names.
  const badgeAlt = $derived.by(() => {
    const monitor = monitors.find((m) => m.tag === badgeConfig.tag);
    const typeLabel =
      badgeConfig.badgeType === "status"
        ? translateForLocale(statusLocale, "Status", defaultLocale)
        : badgeConfig.badgeType === "uptime"
          ? "Uptime"
          : "Latency";
    const label = (badgeConfig.label || monitor?.name || "").trim();
    return label ? `${label} ${typeLabel}` : typeLabel;
  });
  // These are snippets to paste into other documents. Keep names literal in both syntaxes.
  function escapeAttribute(value: string) {
    return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  }
  const markdownAlt = $derived(badgeAlt.replace(/[\\[\]*_`~<>&"]/g, (c) => `&#${c.charCodeAt(0)};`));
  const markdownSnippet = $derived(badgeUrl ? `![${markdownAlt}](${badgeUrl})` : "");
  const htmlSnippet = $derived(
    badgeUrl ? `<img src="${escapeAttribute(badgeUrl)}" alt="${escapeAttribute(badgeAlt)}" />` : ""
  );

  async function fetchMonitors() {
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getMonitors", data: { status: "ACTIVE", is_hidden: "NO" } })
      });
      const result = await response.json();
      if (response.ok && Array.isArray(result)) {
        monitors = result;
        badgeConfig.tag = "_";
      }
    } catch {
      // Ignore errors
    }
  }

  let domain = $state("");
  let protocol = $state("");

  let refreshing = $state(false);
  let localeError = $state(false);
  async function refreshPreview() {
    if (refreshing) return;
    refreshing = true;
    try {
      if (badgeConfig.badgeType === "status") {
        await fetchActivatedLocales();
        if (localeError) return;
      }
      previewKey++;
    } finally {
      refreshing = false;
    }
  }

  async function fetchActivatedLocales() {
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getAllSiteData" })
      });
      const result: Partial<SiteDataTransformed> & { error?: string } = await response.json();
      if (!response.ok || result.error) {
        localeError = true;
        return;
      }
      const selectedCodes = new Set(result.i18n?.locales?.filter((item) => item.selected).map((item) => item.code));
      defaultLocale = result.i18n?.defaultLocale || "en";
      activatedLocales = availableLocalesList.filter((item) => selectedCodes.has(item.code));
      if (!selectedCodes.has(badgeConfig.locale)) badgeConfig.locale = "";
      localeError = false;
    } catch {
      localeError = true;
    }
  }

  onMount(async () => {
    protocol = window.location.protocol;
    domain = window.location.host;
    loading = true;
    await Promise.all([fetchMonitors(), fetchActivatedLocales()]);
    loading = false;
  });
</script>

<div class="flex w-full flex-col gap-4 p-4">
  {#if loading}
    <div class="flex items-center justify-center py-12">
      <Spinner class="size-8" />
    </div>
  {:else}
    <div class="flex flex-col gap-6">
      <Card.Root>
        <Card.Header>
          <Card.Title>{$adminT("Badge Generator")}</Card.Title>
          <Card.Description>
            {$adminT("Create a customizable badge to display the status, uptime, or latency of your monitors")}
          </Card.Description>
        </Card.Header>
        <Card.Content>
          <div class="grid grid-cols-2 gap-4">
            <div class="flex flex-col gap-4 border-r pr-4">
              <div class="flex flex-col gap-2">
                <Label for="monitor-select">{$adminT("Monitor")}</Label>
                <Select.Root
                  type="single"
                  value={badgeConfig.tag}
                  onValueChange={(v) => {
                    if (v) badgeConfig.tag = v;
                  }}
                >
                  <Select.Trigger id="monitor-select" class="w-full">
                    {badgeConfig.tag === "_"
                      ? $adminT("All Monitors")
                      : monitors.find((m) => m.tag === badgeConfig.tag)?.name || $adminT("Select a monitor")}
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="_">{$adminT("All Monitors")}</Select.Item>
                    {#each monitors as monitor (monitor.tag)}
                      <Select.Item value={monitor.tag}>{monitor.name}</Select.Item>
                    {/each}
                  </Select.Content>
                </Select.Root>
              </div>

              <!-- Badge Type -->
              <div class="flex flex-col gap-2">
                <Label for="badge-type">{$adminT("Badge Type")}</Label>
                <Select.Root
                  type="single"
                  value={badgeConfig.badgeType}
                  onValueChange={(v) => {
                    if (v) badgeConfig.badgeType = v as "status" | "uptime" | "latency";
                  }}
                >
                  <Select.Trigger id="badge-type" class="w-full">
                    {$adminT(
                      badgeConfig.badgeType === "status"
                        ? "Status"
                        : badgeConfig.badgeType === "uptime"
                          ? "Uptime"
                          : "Latency"
                    )}
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="status">{$adminT("Status")}</Select.Item>
                    <Select.Item value="uptime">{$adminT("Uptime")}</Select.Item>
                    <Select.Item value="latency">{$adminT("Latency")}</Select.Item>
                  </Select.Content>
                </Select.Root>
                <p class="text-muted-foreground text-xs">
                  {#if badgeConfig.badgeType === "status"}
                    {$adminT("Shows current real-time status (UP, DOWN, DEGRADED)")}
                  {:else if badgeConfig.badgeType === "uptime"}
                    {$adminT("Shows uptime percentage over a time period")}
                  {:else}
                    {$adminT("Shows latency over a time period")}
                  {/if}
                </p>
              </div>

              <!-- Locale (only for status badges) -->
              {#if badgeConfig.badgeType === "status" && activatedLocales.length > 0}
                <div class="flex flex-col gap-2">
                  <Label for="badge-locale">{$adminT("Language")}</Label>
                  <Select.Root
                    type="single"
                    value={badgeConfig.locale || followSite}
                    onValueChange={(v) => {
                      if (v) badgeConfig.locale = v === followSite ? "" : v;
                    }}
                  >
                    <Select.Trigger id="badge-locale" class="w-full">
                      {badgeConfig.locale ? displayLanguage(badgeConfig.locale) : defaultLabel}
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value={followSite}>{defaultLabel}</Select.Item>
                      {#each activatedLocales as locale (locale.code)}
                        <Select.Item value={locale.code}>{displayLanguage(locale.code)}</Select.Item>
                      {/each}
                    </Select.Content>
                  </Select.Root>
                  <p class="text-muted-foreground text-xs">
                    {$adminT("Choose a language to keep it in the badge URL, or follow the site default.")}
                  </p>
                </div>
              {/if}

              {#if badgeConfig.badgeType === "status" && localeError}
                <p role="alert">{$adminT("Failed to load site data")}</p>
              {/if}

              <!-- Duration (only for uptime/latency) -->
              {#if badgeConfig.badgeType !== "status"}
                <div class="flex flex-col gap-2">
                  <Label for="duration">{$adminT("Time Period")}</Label>
                  <Select.Root
                    type="single"
                    value={badgeConfig.sinceLast.toString()}
                    onValueChange={(v) => {
                      if (v) badgeConfig.sinceLast = parseInt(v);
                    }}
                  >
                    <Select.Trigger id="duration" class="w-full">
                      {$adminT(String(durationPresets.find((d) => d.value === badgeConfig.sinceLast)?.label ?? "")) ||
                        $adminT("Custom")}
                    </Select.Trigger>
                    <Select.Content>
                      {#each durationPresets as preset (preset.value)}
                        <Select.Item value={preset.value.toString()}>{$adminT(String(preset.label ?? ""))}</Select.Item>
                      {/each}
                    </Select.Content>
                  </Select.Root>
                </div>

                <!-- Hide Duration Toggle -->
                <div class="flex items-center justify-between">
                  <div class="space-y-0.5">
                    <Label for="hide-duration">{$adminT("Hide Duration")}</Label>
                    <p class="text-muted-foreground text-xs">{$adminT("Don't show the time period on the badge")}</p>
                  </div>
                  <Switch
                    id="hide-duration"
                    checked={badgeConfig.hideDuration}
                    onCheckedChange={(checked) => (badgeConfig.hideDuration = checked)}
                  />
                </div>
              {/if}

              <!-- Latency Metric (only for latency) -->
              {#if badgeConfig.badgeType === "latency"}
                <div class="flex flex-col gap-2">
                  <Label for="latency-metric">{$adminT("Latency Metric")}</Label>
                  <Select.Root
                    type="single"
                    value={badgeConfig.metric}
                    onValueChange={(v) => {
                      if (v) badgeConfig.metric = v as "average" | "maximum" | "minimum";
                    }}
                  >
                    <Select.Trigger id="latency-metric" class="w-full">
                      {badgeConfig.metric === "average"
                        ? $adminT("Average")
                        : badgeConfig.metric === "maximum"
                          ? $adminT("Maximum")
                          : $adminT("Minimum")}
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value="average">{$adminT("Average")}</Select.Item>
                      <Select.Item value="maximum">{$adminT("Maximum")}</Select.Item>
                      <Select.Item value="minimum">{$adminT("Minimum")}</Select.Item>
                    </Select.Content>
                  </Select.Root>
                  <p class="text-muted-foreground text-xs">
                    {$adminT("Select which latency metric to display on the badge")}
                  </p>
                </div>
              {/if}

              <!-- Badge Style -->
              <div class="flex flex-col gap-2">
                <Label for="badge-style">{$adminT("Style")}</Label>
                <Select.Root
                  type="single"
                  value={badgeConfig.style}
                  onValueChange={(v) => {
                    if (v) badgeConfig.style = v as BadgeStyle;
                  }}
                >
                  <Select.Trigger id="badge-style" class="w-full">
                    {$adminT(badgeConfig.style)}
                  </Select.Trigger>
                  <Select.Content>
                    {#each BADGE_STYLES as style (style)}
                      <Select.Item value={style} class="">{$adminT(style)}</Select.Item>
                    {/each}
                  </Select.Content>
                </Select.Root>
              </div>

              <!-- Custom Label -->
              <div class="flex flex-col gap-2">
                <Label for="custom-label">{$adminT("Custom Label")}</Label>
                <Input
                  id="custom-label"
                  bind:value={badgeConfig.label}
                  placeholder={$adminT("Leave empty to use monitor name")}
                />
              </div>

              <!-- Colors -->
              <div class="grid grid-cols-2 gap-4">
                <div class="flex flex-col gap-2">
                  <Label>{$adminT("Label Color")}</Label>
                  <div class="flex items-center gap-2">
                    <ColorPicker
                      bind:hex={badgeConfig.labelColor}
                      label=""
                      --picker-width="150px"
                      --picker-height="150px"
                    />
                    <Input bind:value={badgeConfig.labelColor} class="w-24 font-mono text-xs" />
                  </div>
                </div>
                <div class="flex flex-col gap-2">
                  <Label>{$adminT("Badge Color")}</Label>
                  <div class="flex items-center gap-2">
                    <ColorPicker bind:hex={badgeConfig.color} label="" --picker-width="150px" --picker-height="150px" />
                    <Input bind:value={badgeConfig.color} class="w-24 font-mono text-xs" />
                  </div>
                </div>
              </div>
            </div>
            <div class="flex flex-col gap-4">
              {#if badgeConfig.tag}
                <div>
                  <p class="flex items-center justify-between">
                    <span>{$adminT("Preview")}</span>
                    <Button
                      aria-label={$adminT("Refresh preview")}
                      variant="ghost"
                      size="icon-sm"
                      onclick={refreshPreview}
                      disabled={!badgeConfig.tag || refreshing}
                    >
                      <RefreshCwIcon class="size-4" />
                    </Button>
                  </p>
                  <p class="text-muted-foreground text-sm">{$adminT("See how your badge will look")}</p>
                </div>
                <!-- Badge Preview -->
                <div class="bg-muted/50 flex items-center justify-center rounded-lg border p-8">
                  {#key previewKey}
                    <img src={badgeUrl} alt={$adminT("Badge preview")} class="max-w-full" />
                  {/key}
                </div>

                <!-- URL -->
                <div class="space-y-2">
                  <Label for="badge-url">{$adminT("Badge URL")}</Label>
                  <div class="flex gap-2">
                    <Input id="badge-url" value={badgeUrl} readonly class="font-mono text-xs" />
                    <CopyButton text={badgeUrl}>
                      <CopyIcon class="size-4" />
                    </CopyButton>
                  </div>
                </div>

                <!-- Markdown -->
                <div class="space-y-2">
                  <Label for="badge-markdown">{$adminT("Markdown")}</Label>
                  <div class="flex gap-2">
                    <Input id="badge-markdown" value={markdownSnippet} readonly class="font-mono text-xs" />
                    <CopyButton text={markdownSnippet}>
                      <CopyIcon class="size-4" />
                    </CopyButton>
                  </div>
                </div>

                <!-- HTML -->
                <div class="space-y-2">
                  <Label for="badge-html">{$adminT("HTML")}</Label>
                  <div class="flex gap-2">
                    <Input id="badge-html" value={htmlSnippet} readonly class="font-mono text-xs" />
                    <CopyButton text={htmlSnippet}>
                      <CopyIcon class="size-4" />
                    </CopyButton>
                  </div>
                </div>
              {:else}
                <div class="text-muted-foreground flex items-center justify-center py-12 text-center">
                  {$adminT("Select a monitor to preview the badge")}
                </div>
              {/if}
            </div>
          </div>
        </Card.Content>
      </Card.Root>
    </div>
  {/if}
</div>
