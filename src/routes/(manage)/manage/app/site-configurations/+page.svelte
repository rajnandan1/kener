<script lang="ts">
  import { getAdminI18n } from "$lib/admin-i18n/context";
  const { t: adminT } = getAdminI18n();

  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Textarea } from "$lib/components/ui/textarea/index.js";
  import { Spinner } from "$lib/components/ui/spinner/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as RadioGroup from "$lib/components/ui/radio-group/index.js";
  import GC from "$lib/global-constants.js";
  import { ResolveEventListPlacement } from "$lib/clientTools";
  import SaveIcon from "@lucide/svelte/icons/save";
  import Loader from "@lucide/svelte/icons/loader";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import XIcon from "@lucide/svelte/icons/x";
  import ImageIcon from "@lucide/svelte/icons/image";
  import Plus from "@lucide/svelte/icons/plus";
  import CopyButton from "$lib/components/CopyButton.svelte";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
  import { onMount } from "svelte";
  import { toast } from "svelte-sonner";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { page } from "$app/state";
  import { CanEditAdvancedSettings } from "$lib/allPerms.js";
  import type {
    DataRetentionPolicy,
    EventDisplaySettings,
    EventListPlacement,
    GlobalPageVisibilitySettings,
    SitemapXMLConfig,
    GlobalMaintenanceNotificationSettings
  } from "$lib/types/site.js";
  interface NavItem {
    name: string;
    url: string;
    iconURL: string;
    uploading?: boolean;
  }

  // Form state
  let loading = $state(true);
  let savingSiteInfo = $state(false);
  let savingLogo = $state(false);
  let savingFavicon = $state(false);
  let savingSocialPreviewImage = $state(false);
  let savingNav = $state(false);
  let savingSubMenuOptions = $state(false);
  let savingGlobalPageVisibilitySettings = $state(false);
  let savingDataRetentionPolicy = $state(false);
  let savingEventDisplaySettings = $state(false);
  let savingSitemap = $state(false);
  let savingMaintenanceNotificationSettings = $state(false);
  let uploadingLogo = $state(false);
  let uploadingFavicon = $state(false);
  let uploadingSocialPreviewImage = $state(false);

  const defaultEventDisplaySettings: EventDisplaySettings = page.data.seedSiteData.eventDisplaySettings;

  interface SiteDataForm {
    siteName: string;
    siteURL: string;
    logo: string;
    favicon: string;
    socialPreviewImage: string | null;
  }

  // Site data
  let siteData = $state<SiteDataForm>({
    siteName: "",
    siteURL: "",
    logo: "",
    favicon: "",
    socialPreviewImage: null
  });

  // Navigation data
  let nav = $state<NavItem[]>([]);

  // Sub Menu Options
  let subMenuOptions = $state({
    showShareBadgeMonitor: true,
    showShareEmbedMonitor: true,
    showRssFeed: true
  });

  const defaultGlobalPageVisibilitySettings: GlobalPageVisibilitySettings =
    page.data.seedSiteData.globalPageVisibilitySettings;

  let globalPageVisibilitySettings = $state<GlobalPageVisibilitySettings>(
    structuredClone(defaultGlobalPageVisibilitySettings)
  );

  let dataRetentionPolicy = $state<DataRetentionPolicy>(page.data.seedSiteData.dataRetentionPolicy);

  let eventDisplaySettings = $state<EventDisplaySettings>(structuredClone(defaultEventDisplaySettings));
  let metaSiteTitle = $state("");
  let metaSiteDescription = $state("");

  const defaultSitemap: SitemapXMLConfig = page.data.seedSiteData.sitemap;
  let sitemap = $state<SitemapXMLConfig>(structuredClone(defaultSitemap));

  const defaultMaintenanceNotificationSettings: GlobalMaintenanceNotificationSettings =
    page.data.seedSiteData.globalMaintenanceNotificationSettings;
  let maintenanceNotificationSettings = $state<GlobalMaintenanceNotificationSettings>(
    structuredClone(defaultMaintenanceNotificationSettings)
  );

  const sitemapURL = $derived(
    siteData.siteURL ? siteData.siteURL.replace(/\/$/, "") + clientResolver(resolve, "/sitemap.xml") : ""
  );

  let currentOrigin = $state("");

  function onForceExclusivityChange(checked: boolean | "indeterminate") {
    const enabled = checked === true;
    globalPageVisibilitySettings.forceExclusivity = enabled;
    if (enabled) {
      globalPageVisibilitySettings.showSwitcher = true;
    }
  }

  function parseOriginOnlyURL(value: string): URL | null {
    try {
      const trimmedValue = value.trim();
      if (!trimmedValue) return null;

      const url = new URL(trimmedValue);
      if (!url.hostname || !["http:", "https:"].includes(url.protocol)) return null;
      if (url.username || url.password) return null;
      if (url.pathname !== "/" || url.search || url.hash) return null;

      return url;
    } catch {
      return null;
    }
  }

  const parsedSiteOriginURL = $derived(parseOriginOnlyURL(siteData.siteURL));
  const isOriginOnlySiteURL = $derived(parsedSiteOriginURL !== null);
  const enteredSiteOrigin = $derived(parsedSiteOriginURL?.origin ?? "");
  const hasOriginMismatch = $derived(
    Boolean(currentOrigin && enteredSiteOrigin && currentOrigin !== enteredSiteOrigin)
  );

  const canEditAdvancedSettings = $derived(CanEditAdvancedSettings(page.data.userPermissions));

  // Validation
  const isValidSiteInfo = $derived(
    siteData.siteName.trim().length > 0 &&
      (!canEditAdvancedSettings || (siteData.siteURL.trim().length > 0 && isOriginOnlySiteURL))
  );

  async function fetchSiteData() {
    loading = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "getAllSiteData" })
      });
      if (response.ok) {
        const data = await response.json();
        siteData = {
          siteName: data.siteName || "",
          siteURL: data.siteURL || "",
          logo: data.logo || "",
          favicon: data.favicon || "",
          socialPreviewImage: data.socialPreviewImage || null
        };
        if (data.nav) {
          nav = data.nav.map((item: NavItem) => ({
            name: item.name || "",
            url: item.url || "",
            iconURL: item.iconURL || ""
          }));
        }
        if (data.subMenuOptions) {
          subMenuOptions = {
            showShareBadgeMonitor: data.subMenuOptions.showShareBadgeMonitor ?? true,
            showShareEmbedMonitor: data.subMenuOptions.showShareEmbedMonitor ?? true,
            showRssFeed: data.subMenuOptions.showRssFeed ?? true
          };
        }

        if (data.globalPageVisibilitySettings) {
          try {
            const parsed =
              typeof data.globalPageVisibilitySettings === "string"
                ? JSON.parse(data.globalPageVisibilitySettings)
                : data.globalPageVisibilitySettings;

            globalPageVisibilitySettings = {
              ...structuredClone(defaultGlobalPageVisibilitySettings),
              ...parsed,
              showSwitcher: Boolean(parsed?.showSwitcher ?? true),
              forceExclusivity: Boolean(parsed?.forceExclusivity ?? false)
            };
          } catch {
            globalPageVisibilitySettings = structuredClone(defaultGlobalPageVisibilitySettings);
          }
        } else {
          globalPageVisibilitySettings = structuredClone(defaultGlobalPageVisibilitySettings);
        }

        dataRetentionPolicy = {
          enabled: data.dataRetentionPolicy?.enabled ?? true,
          retentionDays: data.dataRetentionPolicy?.retentionDays ?? 90
        };

        if (data.eventDisplaySettings) {
          try {
            eventDisplaySettings = parseEventDisplaySettings(data.eventDisplaySettings);
          } catch {
            eventDisplaySettings = structuredClone(defaultEventDisplaySettings);
          }
        } else {
          eventDisplaySettings = structuredClone(defaultEventDisplaySettings);
        }

        metaSiteTitle = data.metaSiteTitle || "";
        metaSiteDescription = data.metaSiteDescription || "";
        if (data.sitemap) {
          try {
            const parsed = typeof data.sitemap === "string" ? JSON.parse(data.sitemap) : data.sitemap;
            sitemap = {
              mode: parsed?.mode ?? "auto",
              urls: Array.isArray(parsed?.urls) ? parsed.urls : []
            };
          } catch {
            sitemap = structuredClone(defaultSitemap);
          }
        } else {
          sitemap = structuredClone(defaultSitemap);
        }

        if (data.globalMaintenanceNotificationSettings) {
          try {
            const parsed =
              typeof data.globalMaintenanceNotificationSettings === "string"
                ? JSON.parse(data.globalMaintenanceNotificationSettings)
                : data.globalMaintenanceNotificationSettings;
            maintenanceNotificationSettings = {
              ...structuredClone(defaultMaintenanceNotificationSettings),
              ...parsed,
              event_types: {
                ...structuredClone(defaultMaintenanceNotificationSettings.event_types),
                ...parsed?.event_types
              }
            };
          } catch {
            maintenanceNotificationSettings = structuredClone(defaultMaintenanceNotificationSettings);
          }
        } else {
          maintenanceNotificationSettings = structuredClone(defaultMaintenanceNotificationSettings);
        }
      }
    } catch (e) {
      toast.error($adminT("Failed to load site data"));
    } finally {
      loading = false;
    }
  }

  async function saveSiteInfo() {
    if (!isValidSiteInfo) return;

    savingSiteInfo = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: {
            siteName: siteData.siteName,
            siteURL: canEditAdvancedSettings ? siteData.siteURL : undefined
          }
        })
      });

      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Site information saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save site information"));
    } finally {
      savingSiteInfo = false;
    }
  }

  async function saveLogo() {
    savingLogo = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { logo: siteData.logo }
        })
      });

      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Logo saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save logo"));
    } finally {
      savingLogo = false;
    }
  }

  async function saveFavicon() {
    savingFavicon = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { favicon: siteData.favicon }
        })
      });

      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Favicon saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save favicon"));
    } finally {
      savingFavicon = false;
    }
  }

  async function saveSocialPreviewImage() {
    savingSocialPreviewImage = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: {
            socialPreviewImage: siteData.socialPreviewImage,
            metaSiteTitle: metaSiteTitle,
            metaSiteDescription: metaSiteDescription
          }
        })
      });

      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Social preview & SEO settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save social preview & SEO settings"));
    } finally {
      savingSocialPreviewImage = false;
    }
  }

  async function saveNavigation() {
    savingNav = true;
    try {
      const cleanNav = nav.map((item) => ({
        name: item.name,
        url: item.url,
        iconURL: item.iconURL
      }));
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { nav: JSON.stringify(cleanNav) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Navigation saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save navigation"));
    } finally {
      savingNav = false;
    }
  }

  async function saveSubMenuOptions() {
    savingSubMenuOptions = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { subMenuOptions: JSON.stringify(subMenuOptions) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Sub menu options saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save sub menu options"));
    } finally {
      savingSubMenuOptions = false;
    }
  }

  async function saveGlobalPageVisibilitySettings() {
    savingGlobalPageVisibilitySettings = true;
    try {
      const payload: GlobalPageVisibilitySettings = {
        showSwitcher: globalPageVisibilitySettings.forceExclusivity ? true : globalPageVisibilitySettings.showSwitcher,
        forceExclusivity: globalPageVisibilitySettings.forceExclusivity
      };

      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { globalPageVisibilitySettings: JSON.stringify(payload) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        globalPageVisibilitySettings = payload;
        toast.success($adminT("Global page visibility settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save global page visibility settings"));
    } finally {
      savingGlobalPageVisibilitySettings = false;
    }
  }

  async function saveDataRetentionPolicy() {
    savingDataRetentionPolicy = true;
    try {
      const safeRetentionDays = Math.max(1, Number(dataRetentionPolicy.retentionDays) || 90);
      const payload: DataRetentionPolicy = {
        enabled: dataRetentionPolicy.enabled,
        retentionDays: safeRetentionDays
      };

      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { dataRetentionPolicy: JSON.stringify(payload) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        dataRetentionPolicy.retentionDays = safeRetentionDays;
        toast.success($adminT("Data retention policy saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save data retention policy"));
    } finally {
      savingDataRetentionPolicy = false;
    }
  }

  async function saveEventDisplaySettings() {
    savingEventDisplaySettings = true;
    try {
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { eventDisplaySettings: JSON.stringify(eventDisplaySettings) }
        })
      });

      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Event display settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save event display settings"));
    } finally {
      savingEventDisplaySettings = false;
    }
  }

  function parseEventDisplaySettings(value: unknown): EventDisplaySettings {
    const parsed = (typeof value === "string" ? JSON.parse(value) : value) as Partial<EventDisplaySettings> | null;
    const defaults = structuredClone(defaultEventDisplaySettings);

    return {
      showInlineEvents:
        typeof parsed?.showInlineEvents === "boolean" ? parsed.showInlineEvents : defaults.showInlineEvents,
      eventListPlacement: ResolveEventListPlacement(parsed),
      incidents: {
        ...defaults.incidents,
        ...parsed?.incidents,
        ongoing: {
          ...defaults.incidents.ongoing,
          ...parsed?.incidents?.ongoing
        },
        resolved: {
          ...defaults.incidents.resolved,
          ...parsed?.incidents?.resolved
        }
      },
      maintenances: {
        ...defaults.maintenances,
        ...parsed?.maintenances,
        ongoing: {
          ...defaults.maintenances.ongoing,
          ...parsed?.maintenances?.ongoing
        },
        past: {
          ...defaults.maintenances.past,
          ...parsed?.maintenances?.past
        },
        upcoming: {
          ...defaults.maintenances.upcoming,
          ...parsed?.maintenances?.upcoming
        }
      }
    };
  }

  function addSitemapUrl() {
    sitemap.urls = [...sitemap.urls, { loc: "" }];
  }

  function removeSitemapUrl(index: number) {
    sitemap.urls = sitemap.urls.filter((_, i) => i !== index);
  }

  const isValidSitemap = $derived(
    sitemap.mode !== "manual" || (sitemap.urls.length > 0 && sitemap.urls.every((u) => u.loc.trim().length > 0))
  );

  async function saveSitemap() {
    if (!isValidSitemap) return;
    savingSitemap = true;
    try {
      const payload: SitemapXMLConfig = {
        mode: sitemap.mode,
        urls:
          sitemap.mode !== "off" ? sitemap.urls.map((u) => ({ loc: u.loc.trim() })).filter((u) => u.loc.length > 0) : []
      };

      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { sitemap: JSON.stringify(payload) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        toast.success($adminT("Sitemap settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save sitemap settings"));
    } finally {
      savingSitemap = false;
    }
  }

  async function saveMaintenanceNotificationSettings() {
    const bufferHours = Number(maintenanceNotificationSettings.reminder_buffer_hours);
    if (!Number.isFinite(bufferHours) || bufferHours < 1) {
      toast.error($adminT("Reminder buffer hours must be a number of at least 1"));
      return;
    }
    savingMaintenanceNotificationSettings = true;
    try {
      const payload: GlobalMaintenanceNotificationSettings = {
        event_types: {
          created: maintenanceNotificationSettings.event_types.created,
          reminder: maintenanceNotificationSettings.event_types.reminder,
          started: maintenanceNotificationSettings.event_types.started,
          ended: maintenanceNotificationSettings.event_types.ended
        },
        reminder_buffer_hours: Math.max(1, Math.floor(bufferHours))
      };

      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "storeSiteData",
          data: { globalMaintenanceNotificationSettings: JSON.stringify(payload) }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        maintenanceNotificationSettings.reminder_buffer_hours = payload.reminder_buffer_hours;
        toast.success($adminT("Maintenance notification settings saved successfully"));
      }
    } catch (e) {
      toast.error($adminT("Failed to save maintenance notification settings"));
    } finally {
      savingMaintenanceNotificationSettings = false;
    }
  }

  async function handleImageUpload(event: Event, type: "logo" | "favicon" | "socialPreviewImage"): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    // Validate file type
    const allowedTypes = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      toast.error($adminT("Invalid file type. Allowed: PNG, JPG, SVG, WebP"));
      return;
    }

    // Validate file size (max 2MB)
    if (file.size > GC.MAX_UPLOAD_BYTES) {
      toast.error(
        $adminT("File too large. Maximum size is {value1}MB", { value1: GC.MAX_UPLOAD_BYTES / (1024 * 1024) })
      );
      return;
    }

    if (type === "logo") {
      uploadingLogo = true;
    } else if (type === "favicon") {
      uploadingFavicon = true;
    } else {
      uploadingSocialPreviewImage = true;
    }

    try {
      // Convert file to base64
      const base64 = await fileToBase64(file);

      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "uploadImage",
          data: {
            base64,
            mimeType: file.type,
            fileName: file.name,
            maxWidth: type === "favicon" ? 64 : type === "socialPreviewImage" ? 640 : 256,
            maxHeight: type === "favicon" ? 64 : type === "socialPreviewImage" ? 320 : 256,
            forceDimensions: type === "socialPreviewImage"
          }
        })
      });

      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        if (type === "logo") {
          siteData.logo = result.url;
        } else if (type === "socialPreviewImage") {
          siteData.socialPreviewImage = result.url;
        } else {
          siteData.favicon = result.url;
        }
        toast.success(
          $adminT("{value1} uploaded successfully", {
            value1: $adminT(type === "logo" ? "Logo" : type === "favicon" ? "Favicon" : "Social preview image")
          })
        );
      }
    } catch (e) {
      toast.error(
        $adminT("Failed to upload {type}", {
          type: $adminT(type === "logo" ? "Logo" : type === "favicon" ? "Favicon" : "Social preview image")
        })
      );
    } finally {
      if (type === "logo") {
        uploadingLogo = false;
      } else if (type === "favicon") {
        uploadingFavicon = false;
      } else {
        uploadingSocialPreviewImage = false;
      }
      // Reset input
      input.value = "";
    }
  }

  async function handleNavIconUpload(event: Event, index: number) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    if (file.size > 102400) {
      toast.error($adminT("File size should be less than 100KB"));
      return;
    }

    nav[index].uploading = true;
    try {
      const base64 = await fileToBase64(file);
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "uploadImage",
          data: {
            base64,
            mimeType: file.type,
            fileName: file.name,
            maxWidth: 32,
            maxHeight: 32
          }
        })
      });
      const result = await response.json();
      if (result.error) {
        toast.error($adminT(result.error));
      } else {
        nav[index].iconURL = result.url;
      }
    } catch (e) {
      toast.error($adminT("Failed to upload icon"));
    } finally {
      nav[index].uploading = false;
    }
  }

  function fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const result = reader.result as string;
        // Remove the data URI prefix (e.g., "data:image/png;base64,")
        const base64 = result.split(",")[1];
        resolve(base64);
      };
      reader.onerror = (error) => reject(error);
    });
  }

  function clearImage(type: "logo" | "favicon" | "socialPreviewImage") {
    if (type === "logo") {
      siteData.logo = "";
    } else if (type === "favicon") {
      siteData.favicon = "";
    } else {
      siteData.socialPreviewImage = null;
    }
  }

  function addNavItem() {
    nav = [...nav, { name: "", url: "", iconURL: "" }];
  }

  function removeNavItem(index: number) {
    nav = nav.filter((_, i) => i !== index);
  }

  onMount(() => {
    currentOrigin = window.location.origin;
    void fetchSiteData();
  });
</script>

<div class="flex w-full flex-col gap-4 p-4">
  <!-- Breadcrumb -->

  {#if loading}
    <div class="flex items-center justify-center py-8">
      <Spinner />
    </div>
  {:else}
    <!-- Site Information Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Site Information")}</Card.Title>
        <Card.Description>{$adminT("Basic information about your status page")}</Card.Description>
      </Card.Header>
      <Card.Content class="space-y-4">
        <div class="grid gap-4 md:grid-cols-2">
          <!-- Site Name -->
          <div class="space-y-2">
            <Label for="siteName">{$adminT("Site Name *")}</Label>
            <Input id="siteName" type="text" bind:value={siteData.siteName} placeholder={$adminT("My Status Page")} />
            <p class="text-muted-foreground text-xs">{$adminT("The name displayed in the header and browser tab")}</p>
          </div>

          <!-- Site URL -->
          <div class="space-y-2">
            <Label for="siteURL">{canEditAdvancedSettings ? $adminT("Site URL *") : $adminT("Site URL")}</Label>
            <Input
              id="siteURL"
              type="url"
              disabled={!canEditAdvancedSettings}
              bind:value={siteData.siteURL}
              placeholder="https://status.example.com"
            />
            {#if !canEditAdvancedSettings}
              <p>{$adminT("Changing the site URL requires settings.write and advanced.write.")}</p>
            {:else if siteData.siteURL.trim().length > 0 && !isOriginOnlySiteURL}
              <p class="text-destructive text-xs">
                {$adminT("Invalid site URL. Please enter only protocol + domain (no path, query, or hash).")}
              </p>
            {/if}
            {#if siteData.siteURL.trim().length > 0 && isOriginOnlySiteURL && hasOriginMismatch}
              <p class="text-xs text-amber-600 dark:text-amber-400">
                {$adminT(
                  "Warning: Entered origin ({enteredSiteOrigin}) does not match current origin ({currentOrigin}).",
                  { enteredSiteOrigin: enteredSiteOrigin, currentOrigin: currentOrigin }
                )}
              </p>
            {/if}
            <p class="text-muted-foreground text-xs">
              {$adminT("Effective URL: {value1}", {
                value1: (isOriginOnlySiteURL ? enteredSiteOrigin : siteData.siteURL) + clientResolver(resolve, "/")
              })}
            </p>
          </div>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button onclick={saveSiteInfo} disabled={savingSiteInfo || !isValidSiteInfo} class="cursor-pointer">
          {#if savingSiteInfo}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Logo Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Logo")}</Card.Title>
        <Card.Description>{$adminT("Upload your site logo (max 256x256px, PNG/JPG/SVG/WebP)")}</Card.Description>
      </Card.Header>
      <Card.Content class="space-y-4">
        <div class="flex items-start gap-4">
          <!-- Preview -->
          <div class="bg-muted flex h-24 w-24 items-center justify-center rounded-lg border">
            {#if siteData.logo}
              <img
                src={clientResolver(resolve, siteData.logo)}
                alt={$adminT("Logo")}
                class="max-h-20 max-w-20 object-contain"
              />
            {:else}
              <ImageIcon class="text-muted-foreground h-8 w-8" />
            {/if}
          </div>

          <!-- Upload Controls -->
          <div class="flex flex-1 flex-col gap-2">
            <div class="flex gap-2">
              <Button
                variant="outline"
                disabled={uploadingLogo}
                onclick={() => document.getElementById("logo-input")?.click()}
              >
                {#if uploadingLogo}
                  <Loader class="h-4 w-4 animate-spin" />
                  {$adminT("Uploading...")}
                {:else}
                  <UploadIcon class="h-4 w-4" />
                  {$adminT("Upload Logo")}
                {/if}
              </Button>
              <input
                id="logo-input"
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp,image/heic,image/heif"
                class="hidden"
                onchange={(e) => handleImageUpload(e, "logo")}
                disabled={uploadingLogo}
              />
              {#if siteData.logo}
                <Button
                  aria-label={$adminT("Remove logo")}
                  variant="ghost"
                  size="icon"
                  onclick={() => clearImage("logo")}
                >
                  <XIcon class="h-4 w-4" />
                </Button>
              {/if}
            </div>
            {#if siteData.logo}
              <p class="text-muted-foreground truncate text-xs">{siteData.logo}</p>
            {/if}
          </div>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button onclick={saveLogo} disabled={savingLogo} class="cursor-pointer">
          {#if savingLogo}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Favicon Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Favicon")}</Card.Title>
        <Card.Description>{$adminT("Upload your site favicon (max 64x64px, PNG/JPG/SVG/WebP)")}</Card.Description>
      </Card.Header>
      <Card.Content class="space-y-4">
        <div class="flex items-start gap-4">
          <!-- Preview -->
          <div class="bg-muted flex h-16 w-16 items-center justify-center rounded-lg border">
            {#if siteData.favicon}
              <img
                src={clientResolver(resolve, siteData.favicon)}
                alt={$adminT("Favicon")}
                class="max-h-12 max-w-12 object-contain"
              />
            {:else}
              <ImageIcon class="text-muted-foreground h-6 w-6" />
            {/if}
          </div>

          <!-- Upload Controls -->
          <div class="flex flex-1 flex-col gap-2">
            <div class="flex gap-2">
              <Button
                variant="outline"
                disabled={uploadingFavicon}
                onclick={() => document.getElementById("favicon-input")?.click()}
              >
                {#if uploadingFavicon}
                  <Loader class="h-4 w-4 animate-spin" />
                  {$adminT("Uploading...")}
                {:else}
                  <UploadIcon class="h-4 w-4" />
                  {$adminT("Upload Favicon")}
                {/if}
              </Button>
              <input
                id="favicon-input"
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp,image/heic,image/heif"
                class="hidden"
                onchange={(e) => handleImageUpload(e, "favicon")}
                disabled={uploadingFavicon}
              />
              {#if siteData.favicon}
                <Button
                  aria-label={$adminT("Remove favicon")}
                  variant="ghost"
                  size="icon"
                  onclick={() => clearImage("favicon")}
                >
                  <XIcon class="h-4 w-4" />
                </Button>
              {/if}
            </div>
            {#if siteData.favicon}
              <p class="text-muted-foreground truncate text-xs">{siteData.favicon}</p>
            {/if}
          </div>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button onclick={saveFavicon} disabled={savingFavicon} class="cursor-pointer">
          {#if savingFavicon}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Social Preview & SEO Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Social Preview & SEO")}</Card.Title>
        <Card.Description>{$adminT("Configure social preview image and meta tags for search engines")}</Card.Description
        >
      </Card.Header>
      <Card.Content class="space-y-4">
        <div class="flex items-start gap-4">
          <!-- Preview -->
          <div class="bg-muted flex h-32 w-64 items-center justify-center rounded-lg border">
            {#if siteData.socialPreviewImage}
              <img
                src={clientResolver(resolve, siteData.socialPreviewImage)}
                alt={$adminT("Social preview")}
                class="h-full w-full rounded-lg object-cover"
              />
            {:else}
              <ImageIcon class="text-muted-foreground h-8 w-8" />
            {/if}
          </div>

          <!-- Upload Controls -->
          <div class="flex flex-1 flex-col gap-2">
            <div class="flex gap-2">
              <Button
                variant="outline"
                disabled={uploadingSocialPreviewImage}
                onclick={() => document.getElementById("social-preview-image-input")?.click()}
              >
                {#if uploadingSocialPreviewImage}
                  <Loader class="h-4 w-4 animate-spin" />
                  {$adminT("Uploading...")}
                {:else}
                  <UploadIcon class="h-4 w-4" />
                  {$adminT("Upload Social Preview")}
                {/if}
              </Button>
              <input
                id="social-preview-image-input"
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp,image/heic,image/heif"
                class="hidden"
                onchange={(e) => handleImageUpload(e, "socialPreviewImage")}
                disabled={uploadingSocialPreviewImage}
              />
              {#if siteData.socialPreviewImage}
                <Button
                  aria-label={$adminT("Remove social preview image")}
                  variant="ghost"
                  size="icon"
                  onclick={() => clearImage("socialPreviewImage")}
                >
                  <XIcon class="h-4 w-4" />
                </Button>
              {/if}
            </div>
            {#if siteData.socialPreviewImage}
              <p class="text-muted-foreground truncate text-xs">{siteData.socialPreviewImage}</p>
            {:else}
              <p class="text-muted-foreground text-xs">
                {$adminT("Optional. Leave empty to use no social preview image.")}
              </p>
            {/if}
          </div>
        </div>

        <div class="space-y-2">
          <Label for="metaSiteTitle">{$adminT("Meta Title")}</Label>
          <Input
            id="metaSiteTitle"
            type="text"
            bind:value={metaSiteTitle}
            placeholder={$adminT("Custom page title for search engines")}
          />
          <p class="text-muted-foreground text-xs">{$adminT("Overrides the default page title in search results")}</p>
        </div>
        <div class="space-y-2">
          <Label for="metaSiteDescription">{$adminT("Meta Description")}</Label>
          <Textarea
            id="metaSiteDescription"
            bind:value={metaSiteDescription}
            placeholder={$adminT("Custom description for search engines")}
            rows={3}
          />
          <p class="text-muted-foreground text-xs">{$adminT("Shown as the snippet text in search engine results")}</p>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button onclick={saveSocialPreviewImage} disabled={savingSocialPreviewImage} class="cursor-pointer">
          {#if savingSocialPreviewImage}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Navigation Menu Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Navigation Menu")}</Card.Title>
        <Card.Description
          >{$adminT("Changing navigation links requires settings.write and advanced.write.")}</Card.Description
        >
      </Card.Header>
      <Card.Content class="space-y-4">
        {#each nav as item, index (index)}
          <div class="flex items-end gap-2 rounded-lg border p-3">
            <div class="grid flex-1 gap-2 sm:grid-cols-3">
              <div class="space-y-1">
                <Label for="nav-name-{index}">{$adminT("Name")}</Label>
                <Input
                  id="nav-name-{index}"
                  type="text"
                  bind:value={item.name}
                  placeholder={$adminT("Documentation")}
                />
              </div>
              <div class="space-y-1">
                <Label for="nav-url-{index}">{$adminT("URL")}</Label>
                <Input id="nav-url-{index}" type="text" bind:value={item.url} placeholder="https://docs.example.com" />
              </div>
              <div class="space-y-1">
                <Label for="nav-icon-{index}">{$adminT("Icon")}</Label>
                <div class="flex items-center gap-2">
                  {#if item.iconURL}
                    <img
                      src={clientResolver(resolve, item.iconURL)}
                      alt={$adminT("Icon")}
                      class="h-6 w-6 object-contain"
                    />
                    <Button
                      aria-label={$adminT("Remove navigation icon")}
                      variant="ghost"
                      size="sm"
                      onclick={() => (item.iconURL = "")}
                    >
                      <XIcon class="h-4 w-4" />
                    </Button>
                  {:else}
                    <Button
                      aria-label={$adminT("Upload navigation icon")}
                      variant="outline"
                      size="sm"
                      disabled={item.uploading}
                      onclick={() => document.getElementById(`nav-icon-input-${index}`)?.click()}
                    >
                      {#if item.uploading}
                        <Loader class="h-4 w-4 animate-spin" />
                      {:else}
                        <UploadIcon class="h-4 w-4" />
                      {/if}
                    </Button>
                  {/if}
                  <input
                    id="nav-icon-input-{index}"
                    type="file"
                    accept="image/png,image/jpeg,image/jpg,image/webp,image/heic,image/heif"
                    class="hidden"
                    onchange={(e) => handleNavIconUpload(e, index)}
                  />
                </div>
              </div>
            </div>
            <Button
              aria-label={$adminT("Remove navigation link")}
              variant="ghost"
              size="icon"
              onclick={() => removeNavItem(index)}
            >
              <XIcon class="h-4 w-4" />
            </Button>
          </div>
        {/each}
        <Button variant="outline" onclick={addNavItem}>
          <Plus class="h-4 w-4" />
          {$adminT("Add Navigation Item")}
        </Button>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button onclick={saveNavigation} disabled={savingNav || !canEditAdvancedSettings} class="cursor-pointer">
          {#if savingNav}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Sub Menu Options Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Monitor Sub Menu Options")}</Card.Title>
        <Card.Description
          >{$adminT("Configure which options appear in the monitor sub menu on the status page")}</Card.Description
        >
      </Card.Header>
      <Card.Content class="space-y-6">
        <div class="flex items-center justify-between">
          <div class="space-y-0.5">
            <Label>{$adminT("Share Badge")}</Label>
            <p class="text-muted-foreground text-xs">
              {$adminT("Show option to get embeddable status and uptime badges for the monitor")}
            </p>
          </div>
          <Switch bind:checked={subMenuOptions.showShareBadgeMonitor} />
        </div>
        <div class="flex items-center justify-between">
          <div class="space-y-0.5">
            <Label>{$adminT("Share Embed")}</Label>
            <p class="text-muted-foreground text-xs">
              {$adminT("Show option to get iframe or script embed code for the monitor")}
            </p>
          </div>
          <Switch bind:checked={subMenuOptions.showShareEmbedMonitor} />
        </div>
        <div class="flex items-center justify-between">
          <div class="space-y-0.5">
            <Label>{$adminT("RSS Feed")}</Label>
            <p class="text-muted-foreground text-xs">
              {$adminT("Show an RSS feed link in the page header. The feed itself is always reachable at /rss.xml.")}
            </p>
          </div>
          <Switch bind:checked={subMenuOptions.showRssFeed} />
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button onclick={saveSubMenuOptions} disabled={savingSubMenuOptions} class="cursor-pointer">
          {#if savingSubMenuOptions}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Global Page Visibility Settings Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Global Page Visibility Settings")}</Card.Title>
        <Card.Description>
          {$adminT("Configure page switcher visibility and global exclusivity behavior for page-linked content.")}
        </Card.Description>
      </Card.Header>
      <Card.Content class="space-y-6">
        <div class="flex items-center justify-between">
          <div class="space-y-0.5">
            <Label>{$adminT("Show page switcher")}</Label>
            <p class="text-muted-foreground text-xs">{$adminT("This will hide the pages dropdown from the menu.")}</p>
          </div>
          <Switch
            bind:checked={globalPageVisibilitySettings.showSwitcher}
            disabled={globalPageVisibilitySettings.forceExclusivity}
          />
        </div>

        <div class="flex items-center justify-between">
          <div class="space-y-0.5">
            <Label>{$adminT("Force exclusivity")}</Label>
            <p class="text-muted-foreground text-xs">
              {$adminT("This sets")} <code>showSwitcher</code>
              {$adminT(
                "to true and makes it read-only. It also enables brand icon link overwrite and calendar event updates for affected monitors. Global events (incidents and maintenances with"
              )}
              <code>is_global=YES</code>{$adminT(") are still shown.")}
            </p>
          </div>
          <Switch checked={globalPageVisibilitySettings.forceExclusivity} onCheckedChange={onForceExclusivityChange} />
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button
          onclick={saveGlobalPageVisibilitySettings}
          disabled={savingGlobalPageVisibilitySettings}
          class="cursor-pointer"
        >
          {#if savingGlobalPageVisibilitySettings}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Data Retention Policy Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Data Retention Policy")}</Card.Title>
        <Card.Description>{$adminT("Configure automatic cleanup for old monitor status data")}</Card.Description>
      </Card.Header>
      <Card.Content class="space-y-6">
        <div class="flex items-center justify-between">
          <div class="space-y-0.5">
            <Label>{$adminT("Enable Data Retention")}</Label>
            <p class="text-muted-foreground text-xs">
              {$adminT("Automatically remove status data older than retention days")}
            </p>
          </div>
          <Switch bind:checked={dataRetentionPolicy.enabled} />
        </div>

        <div class="space-y-2">
          <Label for="retention-days">{$adminT("Retention Days")}</Label>
          <Input
            id="retention-days"
            type="number"
            min="1"
            bind:value={dataRetentionPolicy.retentionDays}
            disabled={!dataRetentionPolicy.enabled}
          />
          <p class="text-muted-foreground text-xs">{$adminT("Default is 90 days if not configured.")}</p>
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button onclick={saveDataRetentionPolicy} disabled={savingDataRetentionPolicy} class="cursor-pointer">
          {#if savingDataRetentionPolicy}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Event Display Settings Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Event Display Settings")}</Card.Title>
        <Card.Description
          >{$adminT("Configure which incidents and maintenances are shown on the site")}</Card.Description
        >
      </Card.Header>
      <Card.Content class="space-y-6">
        <div class="flex items-center justify-between rounded-lg border p-4">
          <div class="space-y-0.5">
            <Label for="events-display-inline">{$adminT("Display Events Inline")}</Label>
            <p class="text-muted-foreground text-xs">
              {$adminT(
                "Turn on to show ongoing incidents and maintenances, and upcoming maintenances, above the monitors."
              )}
            </p>
          </div>
          <Switch id="events-display-inline" bind:checked={eventDisplaySettings.showInlineEvents} />
        </div>

        <div class="space-y-3 rounded-lg border p-4">
          <div class="space-y-0.5">
            <Label>{$adminT("Event List")}</Label>
            <p class="text-muted-foreground text-xs">
              {$adminT("Choose where the list of current and past events appears on status pages.")}
            </p>
          </div>
          <RadioGroup.Root
            aria-label={$adminT("Event List")}
            value={eventDisplaySettings.eventListPlacement}
            onValueChange={(v: string) => (eventDisplaySettings.eventListPlacement = v as EventListPlacement)}
            class="flex flex-col gap-3"
          >
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="button" id="event-list-button" />
              <Label for="event-list-button" class="cursor-pointer font-normal">{$adminT("Top bar button")}</Label>
            </div>
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="aside" id="event-list-aside" />
              <Label for="event-list-aside" class="cursor-pointer font-normal">{$adminT("Side column")}</Label>
            </div>
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="hidden" id="event-list-hidden" />
              <Label for="event-list-hidden" class="cursor-pointer font-normal">{$adminT("Hidden")}</Label>
            </div>
          </RadioGroup.Root>
          <p class="text-muted-foreground text-xs">
            {#if eventDisplaySettings.eventListPlacement === "button"}
              {$adminT("A button in the top bar opens the event list.")}
            {:else if eventDisplaySettings.eventListPlacement === "aside"}
              {$adminT("The event list shows in a column next to the monitors. Monitor pages show the top bar button.")}
            {:else}
              {$adminT("No event list shows. The events pages stay available.")}
            {/if}
          </p>
        </div>

        <!-- Incidents -->
        <div class="space-y-4">
          <div class="flex items-center justify-between">
            <div class="space-y-0.5">
              <Label>{$adminT("Incidents")}</Label>
              <p class="text-muted-foreground text-xs">{$adminT("Enable or disable incident display globally")}</p>
            </div>
            <Switch bind:checked={eventDisplaySettings.incidents.enabled} />
          </div>

          {#if eventDisplaySettings.incidents.enabled}
            <div class="border-muted ml-4 space-y-4 border-l-2 pl-4">
              <div class="flex items-center justify-between">
                <div class="space-y-0.5">
                  <Label>{$adminT("Show Ongoing Incidents")}</Label>
                  <p class="text-muted-foreground text-xs">{$adminT("Display active incidents")}</p>
                </div>
                <Switch bind:checked={eventDisplaySettings.incidents.ongoing.show} />
              </div>

              <div class="flex items-center justify-between">
                <div class="space-y-0.5">
                  <Label>{$adminT("Show Resolved Incidents")}</Label>
                  <p class="text-muted-foreground text-xs">{$adminT("Display recently resolved incidents")}</p>
                </div>
                <Switch bind:checked={eventDisplaySettings.incidents.resolved.show} />
              </div>

              {#if eventDisplaySettings.incidents.resolved.show}
                <div class="grid gap-4 md:grid-cols-2">
                  <div class="space-y-2">
                    <Label for="events-incidents-max-count">{$adminT("Max Resolved Count")}</Label>
                    <Input
                      id="events-incidents-max-count"
                      type="number"
                      min="1"
                      max="50"
                      bind:value={eventDisplaySettings.incidents.resolved.maxCount}
                    />
                  </div>
                  <div class="space-y-2">
                    <Label for="events-incidents-days-in-past">{$adminT("Days in Past")}</Label>
                    <Input
                      id="events-incidents-days-in-past"
                      type="number"
                      min="1"
                      max="90"
                      bind:value={eventDisplaySettings.incidents.resolved.daysInPast}
                    />
                  </div>
                </div>
              {/if}
            </div>
          {/if}
        </div>

        <hr class="border-muted" />

        <!-- Maintenances -->
        <div class="space-y-4">
          <div class="flex items-center justify-between">
            <div class="space-y-0.5">
              <Label>{$adminT("Maintenances")}</Label>
              <p class="text-muted-foreground text-xs">{$adminT("Enable or disable maintenance display globally")}</p>
            </div>
            <Switch bind:checked={eventDisplaySettings.maintenances.enabled} />
          </div>

          {#if eventDisplaySettings.maintenances.enabled}
            <div class="border-muted ml-4 space-y-4 border-l-2 pl-4">
              <div class="flex items-center justify-between">
                <div class="space-y-0.5">
                  <Label>{$adminT("Show Ongoing Maintenances")}</Label>
                  <p class="text-muted-foreground text-xs">{$adminT("Display active maintenance windows")}</p>
                </div>
                <Switch bind:checked={eventDisplaySettings.maintenances.ongoing.show} />
              </div>

              <div class="flex items-center justify-between">
                <div class="space-y-0.5">
                  <Label>{$adminT("Show Past Maintenances")}</Label>
                  <p class="text-muted-foreground text-xs">{$adminT("Display completed maintenance windows")}</p>
                </div>
                <Switch bind:checked={eventDisplaySettings.maintenances.past.show} />
              </div>

              {#if eventDisplaySettings.maintenances.past.show}
                <div class="grid gap-4 md:grid-cols-2">
                  <div class="space-y-2">
                    <Label for="events-maint-past-max-count">{$adminT("Max Past Count")}</Label>
                    <Input
                      id="events-maint-past-max-count"
                      type="number"
                      min="1"
                      max="50"
                      bind:value={eventDisplaySettings.maintenances.past.maxCount}
                    />
                  </div>
                  <div class="space-y-2">
                    <Label for="events-maint-past-days-in-past">{$adminT("Days in Past")}</Label>
                    <Input
                      id="events-maint-past-days-in-past"
                      type="number"
                      min="1"
                      max="90"
                      bind:value={eventDisplaySettings.maintenances.past.daysInPast}
                    />
                  </div>
                </div>
              {/if}

              <div class="flex items-center justify-between">
                <div class="space-y-0.5">
                  <Label>{$adminT("Show Upcoming Maintenances")}</Label>
                  <p class="text-muted-foreground text-xs">{$adminT("Display scheduled maintenance windows")}</p>
                </div>
                <Switch bind:checked={eventDisplaySettings.maintenances.upcoming.show} />
              </div>

              {#if eventDisplaySettings.maintenances.upcoming.show}
                <div class="grid gap-4 md:grid-cols-2">
                  <div class="space-y-2">
                    <Label for="events-maint-upcoming-max-count">{$adminT("Max Upcoming Count")}</Label>
                    <Input
                      id="events-maint-upcoming-max-count"
                      type="number"
                      min="1"
                      max="50"
                      bind:value={eventDisplaySettings.maintenances.upcoming.maxCount}
                    />
                  </div>
                  <div class="space-y-2">
                    <Label for="events-maint-upcoming-days-in-future">{$adminT("Days in Future")}</Label>
                    <Input
                      id="events-maint-upcoming-days-in-future"
                      type="number"
                      min="1"
                      max="90"
                      bind:value={eventDisplaySettings.maintenances.upcoming.daysInFuture}
                    />
                  </div>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button onclick={saveEventDisplaySettings} disabled={savingEventDisplaySettings} class="cursor-pointer">
          {#if savingEventDisplaySettings}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Sitemap Configuration Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Sitemap")}</Card.Title>
        <Card.Description>{$adminT("Configure how your sitemap.xml is generated")}</Card.Description>
      </Card.Header>
      <Card.Content class="space-y-6">
        <div class="space-y-3">
          <Label>{$adminT("Mode")}</Label>
          <RadioGroup.Root
            value={sitemap.mode}
            onValueChange={(v: string) => {
              sitemap.mode = v as SitemapXMLConfig["mode"];
              if (v === "manual" && sitemap.urls.length === 0) {
                sitemap.urls = [{ loc: "" }];
              }
            }}
            class="flex flex-col gap-3"
          >
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="auto" id="sitemap-auto" />
              <Label for="sitemap-auto" class="cursor-pointer font-normal">{$adminT("Auto")}</Label>
            </div>
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="manual" id="sitemap-manual" />
              <Label for="sitemap-manual" class="cursor-pointer font-normal">{$adminT("Manual")}</Label>
            </div>
            <div class="flex items-center space-x-2">
              <RadioGroup.Item value="off" id="sitemap-off" />
              <Label for="sitemap-off" class="cursor-pointer font-normal">{$adminT("Off")}</Label>
            </div>
          </RadioGroup.Root>
          <p class="text-muted-foreground text-xs">
            {#if sitemap.mode === "auto"}
              {$adminT(
                "Sitemap will be auto-generated from your monitors and pages. You can also add additional URLs below."
              )}
            {:else if sitemap.mode === "manual"}
              {$adminT("Provide custom URLs to include in the sitemap.")}
            {:else}
              {$adminT("Sitemap generation is disabled.")}
            {/if}
          </p>
        </div>

        {#if sitemap.mode === "manual" || sitemap.mode === "auto"}
          <div class="space-y-3">
            <Label>{sitemap.mode === "auto" ? $adminT("Additional URLs") : $adminT("URLs")}</Label>
            {#each sitemap.urls as url, index (index)}
              <div class="flex items-center gap-2">
                <Input type="url" bind:value={url.loc} placeholder="https://example.com/page" class="flex-1" />
                <Button
                  aria-label={$adminT("Remove sitemap URL")}
                  variant="ghost"
                  size="icon"
                  onclick={() => removeSitemapUrl(index)}
                  disabled={sitemap.mode === "manual" && sitemap.urls.length <= 1}
                >
                  <XIcon class="h-4 w-4" />
                </Button>
              </div>
            {/each}
            <Button variant="outline" onclick={addSitemapUrl}>
              <Plus class="h-4 w-4" />
              {sitemap.urls.length > 0 ? $adminT("Add More URLs") : $adminT("Add URL")}
            </Button>
            {#if sitemap.mode === "manual" && sitemap.urls.length === 0}
              <p class="text-destructive text-xs">{$adminT("At least one URL is required for manual mode.")}</p>
            {/if}
          </div>
        {/if}
      </Card.Content>
      <Card.Footer class="flex justify-end gap-2">
        {#if sitemap.mode !== "off" && sitemapURL}
          <CopyButton variant="outline" size="default" text={sitemapURL}>
            <CopyIcon class="mr-2 h-4 w-4" />
            {$adminT("Copy URL")}
          </CopyButton>
          <Button
            variant="outline"
            class="cursor-pointer"
            onclick={() => window.open(clientResolver(resolve, "/sitemap.xml"), "_blank")}
          >
            <ExternalLinkIcon class="h-4 w-4" />
            {$adminT("View")}
          </Button>
        {/if}
        <Button onclick={saveSitemap} disabled={savingSitemap || !isValidSitemap} class="cursor-pointer">
          {#if savingSitemap}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>

    <!-- Maintenance Notification Settings Card -->
    <Card.Root>
      <Card.Header>
        <Card.Title>{$adminT("Maintenance Notification Settings")}</Card.Title>
        <Card.Description
          >{$adminT("Configure which maintenance lifecycle events trigger subscriber notifications")}</Card.Description
        >
      </Card.Header>
      <Card.Content class="space-y-6">
        <div class="space-y-4">
          <Label>{$adminT("Event Types")}</Label>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="flex items-center justify-between gap-2 rounded-lg border p-3">
              <div>
                <p class="text-sm font-medium">{$adminT("Created")}</p>
                <p class="text-muted-foreground text-xs">{$adminT("When a maintenance is created")}</p>
              </div>
              <Switch
                checked={maintenanceNotificationSettings.event_types.created}
                onCheckedChange={(v) => {
                  maintenanceNotificationSettings.event_types.created = v === true;
                }}
              />
            </div>
            <div class="flex items-center justify-between gap-2 rounded-lg border p-3">
              <div>
                <p class="text-sm font-medium">{$adminT("Reminder")}</p>
                <p class="text-muted-foreground text-xs">{$adminT("Before a scheduled maintenance starts")}</p>
              </div>
              <Switch
                checked={maintenanceNotificationSettings.event_types.reminder}
                onCheckedChange={(v) => {
                  maintenanceNotificationSettings.event_types.reminder = v === true;
                }}
              />
            </div>
            <div class="flex items-center justify-between gap-2 rounded-lg border p-3">
              <div>
                <p class="text-sm font-medium">{$adminT("Started")}</p>
                <p class="text-muted-foreground text-xs">{$adminT("When a maintenance begins")}</p>
              </div>
              <Switch
                checked={maintenanceNotificationSettings.event_types.started}
                onCheckedChange={(v) => {
                  maintenanceNotificationSettings.event_types.started = v === true;
                }}
              />
            </div>
            <div class="flex items-center justify-between gap-2 rounded-lg border p-3">
              <div>
                <p class="text-sm font-medium">{$adminT("Ended")}</p>
                <p class="text-muted-foreground text-xs">{$adminT("When a maintenance completes")}</p>
              </div>
              <Switch
                checked={maintenanceNotificationSettings.event_types.ended}
                onCheckedChange={(v) => {
                  maintenanceNotificationSettings.event_types.ended = v === true;
                }}
              />
            </div>
          </div>
        </div>

        {#if maintenanceNotificationSettings.event_types.reminder}
          <div class="space-y-2">
            <Label for="reminder-buffer-hours">{$adminT("Reminder Buffer (hours)")}</Label>
            <Input
              id="reminder-buffer-hours"
              type="number"
              min={1}
              bind:value={maintenanceNotificationSettings.reminder_buffer_hours}
            />
            <p class="text-muted-foreground text-xs">
              {$adminT("How many hours before the maintenance start time to send the reminder notification")}
            </p>
          </div>
        {/if}
      </Card.Content>
      <Card.Footer class="flex justify-end">
        <Button
          onclick={saveMaintenanceNotificationSettings}
          disabled={savingMaintenanceNotificationSettings}
          class="cursor-pointer"
        >
          {#if savingMaintenanceNotificationSettings}
            <Loader class="h-4 w-4 animate-spin" />
            {$adminT("Saving...")}
          {:else}
            <SaveIcon class="h-4 w-4" />
            {$adminT("Save")}
          {/if}
        </Button>
      </Card.Footer>
    </Card.Root>
  {/if}
</div>
