<script lang="ts">
  import { createAdminI18n } from "./provider";
  import type { ComponentProps } from "svelte";
  import LanguageSwitcher from "./LanguageSwitcher.svelte";
  import Internationalization from "../../routes/(manage)/manage/app/internationalization/+page.svelte";
  import Forgot from "../../routes/(account)/account/forgot/+page.svelte";
  import Monitor from "../../routes/(manage)/manage/app/monitors/[tag]/+page.svelte";
  import Maintenance from "../../routes/(manage)/manage/app/maintenances/[id]/+page.svelte";
  import AlertList from "../../routes/(manage)/manage/app/alerts/+page.svelte";
  import IncidentList from "../../routes/(manage)/manage/app/incidents/+page.svelte";
  import AlertEditor from "../../routes/(manage)/manage/app/alerts/[alert_config_id]/+page.svelte";
  import Badges from "../../routes/(manage)/manage/app/badges/+page.svelte";
  import AlertLogs from "../../routes/(manage)/manage/app/alerts/logs/[alert_config_id]/+page.svelte";
  import Oidc from "../../routes/(manage)/manage/app/oidc/+page.svelte";
  import DangerZone from "../../routes/(manage)/manage/app/monitors/[tag]/components/DangerZoneCard.svelte";
  import ProviderSettingsPanel from "$lib/components/manage/ProviderSettingsPanel.svelte";
  import { Toaster } from "$lib/components/ui/sonner/index.js";
  import * as Tooltip from "$lib/components/ui/tooltip/index.js";
  import type { MonitorRecord } from "$lib/server/types/db";

  let {
    view
  }: {
    view:
      | "forgot"
      | "internationalization"
      | "alert-list"
      | "incident-list"
      | "alert-logs"
      | "oidc"
      | "danger"
      | "provider"
      | "badges"
      | "missing-monitor"
      | "maintenance"
      | "alert-editor";
  } = $props();
  const alertEditorData = { alert_config_id: "new", userPermissions: [] as string[] } as ComponentProps<
    typeof AlertEditor
  >["data"];
  const forgotData = { view: "request_reset", token: "" } as ComponentProps<typeof Forgot>["data"];
  const maintenanceData = {} as ComponentProps<typeof Maintenance>["data"];
  const monitorData = {} as ComponentProps<typeof Monitor>["data"];
  const alertLogData = { alert_config_id: "1", userPermissions: [] as string[] } as ComponentProps<
    typeof AlertLogs
  >["data"];
  createAdminI18n("pl");
</script>

<LanguageSwitcher />
{#if view === "forgot"}
  <Forgot data={forgotData} />
{:else if view === "internationalization"}
  <Internationalization />
{:else if view === "missing-monitor"}
  <Tooltip.Provider>
    <Monitor params={{ tag: "missing" }} data={monitorData} form={null} />
  </Tooltip.Provider>
{:else if view === "maintenance"}
  <Tooltip.Provider>
    <Maintenance params={{ id: "new" }} data={maintenanceData} />
  </Tooltip.Provider>
{:else if view === "alert-list"}
  <Tooltip.Provider>
    <AlertList />
  </Tooltip.Provider>
{:else if view === "incident-list"}
  <Tooltip.Provider>
    <IncidentList />
  </Tooltip.Provider>
{:else if view === "alert-editor"}
  <Tooltip.Provider>
    <AlertEditor data={alertEditorData} />
  </Tooltip.Provider>
{:else if view === "badges"}
  <Badges />
{:else if view === "alert-logs"}
  <Toaster />
  <Tooltip.Provider>
    <AlertLogs data={alertLogData} />
  </Tooltip.Provider>
{:else if view === "oidc"}
  <Oidc data={{ userPermissions: [] }} />
{:else if view === "danger"}
  <DangerZone monitor={{ id: 1, tag: "Save", name: "Delete" } as MonitorRecord} status="ACTIVE" />
{:else}
  <ProviderSettingsPanel
    initialProviders={[
      { key: "test.provider", label: "Test Provider", isEnabled: false, activeInSite: false, requirements: [] }
    ]}
    description="Test settings"
  />
{/if}
