<script lang="ts">
  import { untrack } from "svelte";
  import { createAdminI18n } from "$lib/admin-i18n/provider";
  import "../layout.css";
  import "../kener.css";
  import "../manage.css";
  import "highlight.js/styles/github-dark.css";
  import { ModeWatcher } from "mode-watcher";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import * as Sidebar from "$lib/components/ui/sidebar/index.js";
  import BlendIcon from "@lucide/svelte/icons/blend";
  import MailboxIcon from "@lucide/svelte/icons/mailbox";
  import AppSidebar from "./manage/app-sidebar.svelte";
  import Settings2Icon from "@lucide/svelte/icons/settings-2";
  import GlobeIcon from "@lucide/svelte/icons/globe";
  import SirenIcon from "@lucide/svelte/icons/siren";
  import BellIcon from "@lucide/svelte/icons/bell";
  import CodeIcon from "@lucide/svelte/icons/code";
  import ChartSplineIcon from "@lucide/svelte/icons/chart-spline";
  import CloudAlertIcon from "@lucide/svelte/icons/cloud-alert";
  import House from "@lucide/svelte/icons/house";
  import BadgeIcon from "@lucide/svelte/icons/id-card";
  import ClockAlertIcon from "@lucide/svelte/icons/clock-alert";
  import BookOpenIcon from "@lucide/svelte/icons/book-open";
  import KeyIcon from "@lucide/svelte/icons/key";
  import UsersIcon from "@lucide/svelte/icons/users";
  import ShieldIcon from "@lucide/svelte/icons/shield";
  import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
  import FingerprintIcon from "@lucide/svelte/icons/fingerprint";
  import Columns3CogIcon from "@lucide/svelte/icons/columns-3-cog";
  import SiteHeader from "./manage/site-header.svelte";
  import TemplateIcon from "@lucide/svelte/icons/layout-template";
  import clientResolver from "$lib/client/resolver.js";
  import DatabaseIcon from "@lucide/svelte/icons/database";

  import { Toaster } from "$lib/components/ui/sonner/index.js";
  import * as Tooltip from "$lib/components/ui/tooltip/index.js";
  import { ROUTE_PERMISSION_MAP } from "$lib/allPerms.js";

  let { children, data } = $props();
  const { locale, t: adminT } = createAdminI18n(untrack(() => data.adminLocale));

  // Navigation items - single source of truth
  const allNavItems = [
    { title: "Site Configurations", url: "/manage/app/site-configurations", icon: Settings2Icon },
    { title: "Internationalization", url: "/manage/app/internationalization", icon: GlobeIcon },
    { title: "Customizations", url: "/manage/app/customizations", icon: Columns3CogIcon },
    { title: "Analytics Providers", url: "/manage/app/analytics-providers", icon: ChartSplineIcon },
    { title: "Captcha Providers", url: "/manage/app/captcha-providers", icon: ShieldCheckIcon },
    { title: "Pages", url: "/manage/app/pages", icon: BookOpenIcon },
    { title: "Monitors", url: "/manage/app/monitors", icon: BlendIcon },
    { title: "Monitoring Data", url: "/manage/app/monitoring-data", icon: DatabaseIcon },
    { title: "Incidents", url: "/manage/app/incidents", icon: CloudAlertIcon },
    { title: "Maintenances", url: "/manage/app/maintenances", icon: ClockAlertIcon },
    { title: "Alerts", url: "/manage/app/alerts", icon: SirenIcon },
    { title: "Subscriptions", url: "/manage/app/subscriptions", icon: BellIcon },
    { title: "Users", url: "/manage/app/users", icon: UsersIcon },
    { title: "Roles", url: "/manage/app/roles", icon: ShieldIcon },
    { title: "OpenID Connect", url: "/manage/app/oidc", icon: FingerprintIcon },
    { title: "Triggers", url: "/manage/app/triggers", icon: MailboxIcon },
    { title: "Templates", url: "/manage/app/templates", icon: TemplateIcon },
    { title: "Badges", url: "/manage/app/badges", icon: BadgeIcon },
    { title: "Embed", url: "/manage/app/embed", icon: CodeIcon },
    { title: "API Keys", url: "/manage/app/api-keys", icon: KeyIcon }
  ];

  const navItems = allNavItems
    .filter((item) => {
      const routeId = `/(manage)${item.url}`;
      const requiredPermission = ROUTE_PERMISSION_MAP[routeId];
      if (requiredPermission === undefined) return false;
      if (requiredPermission === null) return true;
      return (data.userPermissions ?? []).includes(requiredPermission);
    })
    .map((item) => ({ ...item, url: clientResolver(resolve, item.url) }));

  // Derive page title from current URL
  let pageTitle = $derived(navItems.find((item) => page.url.pathname.startsWith(item.url))?.title || "Dashboard");
</script>

<ModeWatcher defaultMode={data.defaultSiteTheme as "light" | "dark" | "system"} />
<div lang={$locale}>
  <Toaster />
</div>

<svelte:head>
  <meta name="robots" content="noindex, nofollow" />
  <title>{$adminT("{pageTitle} | Kener", { pageTitle: $adminT(pageTitle) })}</title>
  <link rel="icon" href={clientResolver(resolve, "/logo96.png")} />
  {#if data.font?.cssSrc}
    <link rel="stylesheet" href={data.font.cssSrc} />
  {/if}
  {@html `
	<style>
		.kener-manage {
			--up: ${data.siteStatusColors.UP};
			--degraded: ${data.siteStatusColors.DEGRADED};
			--down: ${data.siteStatusColors.DOWN};
			--maintenance: ${data.siteStatusColors.MAINTENANCE};
			--accent: ${data.siteStatusColors.ACCENT || "#f4f4f5"};
			--accent-foreground: ${data.siteStatusColors.ACCENT_FOREGROUND || data.siteStatusColors.ACCENT || "#e96e2d"};
			${data.font?.family ? `--font-family:'${data.font.family}', sans-serif;` : ""}
		}
		:is(.dark) .kener-manage {
			--up: ${data.siteStatusColorsDark.UP};
			--degraded: ${data.siteStatusColorsDark.DEGRADED};
			--down: ${data.siteStatusColorsDark.DOWN};
			--maintenance: ${data.siteStatusColorsDark.MAINTENANCE};
			--accent: ${data.siteStatusColorsDark.ACCENT || "#27272a"};
			--accent-foreground: ${data.siteStatusColorsDark.ACCENT_FOREGROUND || data.siteStatusColorsDark.ACCENT || "#e96e2d"};
		}
	</style>`}
</svelte:head>
<main class="kener-manage" lang={$locale}>
  <Sidebar.Provider style="--sidebar-width: calc(var(--spacing) * 72); --header-height: calc(var(--spacing) * 12);">
    <AppSidebar variant="inset" {navItems} />
    <Sidebar.Inset>
      <SiteHeader title={pageTitle} />
      <div class="p-4">
        <div class="@container/main flex flex-1">
          <Tooltip.Provider>
            {@render children()}
          </Tooltip.Provider>
        </div>
      </div>
    </Sidebar.Inset>
  </Sidebar.Provider>
</main>

<style>
  /* Apply the global font family using the CSS variable */
  * {
    font-family: var(--font-family);
  }
</style>
