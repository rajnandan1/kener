<script lang="ts">
  import * as Item from "$lib/components/ui/item/index.js";
  import { t } from "$lib/stores/i18n";
  import { formatDate } from "$lib/stores/datetime";
  import { Button } from "$lib/components/ui/button/index.js";
  import ThemePlus from "$lib/components/ThemePlus.svelte";
  import MonitorOverview from "$lib/components/MonitorOverview.svelte";
  import ArrowUpRight from "@lucide/svelte/icons/arrow-up-right";
  import clientResolver, { absoluteResolve } from "$lib/client/resolver.js";
  import { resolve } from "$app/paths";
  import trackEvent from "$lib/beacon";
  import IncidentItem from "$lib/components/IncidentItem.svelte";
  import MaintenanceItem from "$lib/components/MaintenanceItem.svelte";
  import { page } from "$app/state";
  import { GetSslSecurityState, SslSecurityLabelKey, SslSecurityTextClass, FormatSslRemaining } from "$lib/clientTools";
  import { getSslNowMs } from "$lib/client/sslClock.svelte";
  let { data } = $props();

  let isSsl = $derived(data.monitorType === "SSL");
  let sslSecurity = $derived(GetSslSecurityState(data.monitorSslExpiresAt, getSslNowMs(), data.monitorSslTrusted));
  let sslRemaining = $derived(FormatSslRemaining(data.monitorSslExpiresAt, getSslNowMs()));
  let sslIssuer = $derived(
    [data.monitorIssuerCn && `CN=${data.monitorIssuerCn}`, data.monitorIssuerO && `O=${data.monitorIssuerO}`]
      .filter(Boolean)
      .join(", ")
  );

  // State
  // Closed again for another monitor. The separate value keeps it open when only the data reloads.
  let shownTag = $derived(data.monitorTag);
  let descriptionExpanded = $derived.by(() => {
    void shownTag;
    return false;
  });
  let showInlineEvents = $derived(data.eventDisplaySettings?.showInlineEvents === true);
  let eventListPlacement = $derived(data.eventDisplaySettings?.eventListPlacement);

  function toggleDescription(expanded: boolean) {
    descriptionExpanded = expanded;
    trackEvent("monitor_description_toggled", { expanded, monitorTag: data.monitorTag });
  }

  function trackExternalLinkClick() {
    trackEvent("monitor_external_link_clicked", { monitorTag: data.monitorTag });
  }
</script>

<svelte:head>
  <title>{data.monitorName + " - " + data.siteName}</title>
  <meta property="og:title" content={data.monitorName + " - " + data.siteName} />
  <meta property="og:type" content="website" />
  <meta name="twitter:card" content="summary_large_image" />
  {#if data.monitorDescription}
    <meta name="description" content={data.monitorDescription} />
    <meta property="og:description" content={data.monitorDescription} />
  {/if}
  {#if data.socialPreviewImage}
    <meta property="og:image" content={absoluteResolve(resolve, data.siteUrl, data.socialPreviewImage)} />
    <meta name="twitter:image" content={absoluteResolve(resolve, data.siteUrl, data.socialPreviewImage)} />
  {/if}
</svelte:head>
<div class="flex flex-col gap-3">
  <ThemePlus
    monitor_tags={[data.monitorTag]}
    embedMonitorTag={data.monitorTag}
    hideNotificationsPopover={eventListPlacement === "hidden"}
  />
  <div class="flex flex-col gap-2 px-4 py-2">
    {#if data.monitorImage}
      <img
        src={clientResolver(resolve, data.monitorImage)}
        alt={data.monitorName || "Monitor icon"}
        class="aspect-auto w-12 rounded object-cover"
      />
    {/if}
    <Item.Root class="px-0 py-0 ">
      <Item.Content>
        {#if data.monitorName}
          <h1>
            <Item.Title class="text-3xl">{data.monitorName}</Item.Title>
          </h1>
        {/if}
        {#if data.monitorDescription}
          <h2 class="">
            <Item.Description
              class="text-muted-foreground w-full {descriptionExpanded ? 'line-clamp-none' : ''} text-pretty"
            >
              {#if data.monitorDescription.length > 150 && !descriptionExpanded}
                {data.monitorDescription.slice(0, 150)}...
                <button
                  class="text-accent-foreground inline font-medium hover:underline"
                  onclick={() => toggleDescription(true)}
                >
                  {$t("Read more")}
                </button>
              {:else if data.monitorDescription.length > 150}
                {data.monitorDescription}
                <button
                  class="text-accent-foreground inline font-medium hover:underline"
                  onclick={() => toggleDescription(false)}
                >
                  {$t("Read less")}
                </button>
              {:else}
                {data.monitorDescription}
              {/if}
            </Item.Description>
          </h2>
        {/if}
      </Item.Content>
    </Item.Root>
  </div>
  <div class="bg-background flex flex-col justify-start gap-y-3 rounded-3xl border p-4">
    <div class="relative flex flex-col px-2">
      <h2 class="text-base font-medium">{$t("Last Updated")}</h2>
      <p class="text-muted-foreground text-xs">
        <span>{$formatDate(data.monitorLastStatusTimestamp * 1000, page.data.dateAndTimeFormat.datePlusTime)}</span>
      </p>
      {#if !!data.externalUrl}
        <Button
          variant="outline"
          size="icon-sm"
          class="rounded-btn absolute top-0 right-0"
          href={data.externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          onclick={trackExternalLinkClick}
        >
          <ArrowUpRight class="size-4" />
        </Button>
      {/if}
    </div>
    <div class="flex items-center justify-between px-2">
      <div class="flex flex-col items-start gap-1">
        <p class="text-muted-foreground text-2xl font-semibold {data.textClass}">
          {$t(data.monitorLastStatus)}
        </p>
        <p class="text-muted-foreground text-xs">{$t("Latest Status")}</p>
      </div>
      {#if isSsl}
        <div class="flex flex-col items-end gap-1">
          <p class="text-right text-2xl font-semibold {SslSecurityTextClass(sslSecurity)}">
            {$t(SslSecurityLabelKey(sslSecurity))}
          </p>
          {#if sslRemaining}
            <p class="text-muted-foreground text-right text-xs">
              <bdi>{$t("Time Remaining")}:</bdi> <bdi>{sslRemaining}</bdi>
            </p>
          {/if}
          {#if data.monitorSslExpiresAt}
            <p class="text-muted-foreground text-right text-xs">
              <bdi>{$t("Expires At")}:</bdi> <bdi>{$formatDate(data.monitorSslExpiresAt, "MMMM d, yyyy HH:mm:ss")}</bdi>
            </p>
          {/if}
          {#if sslIssuer}
            <p class="text-muted-foreground text-right text-xs">
              <bdi>{$t("Issued By")}:</bdi> <bdi>{sslIssuer}</bdi>
            </p>
          {/if}
        </div>
      {:else if !!data.monitorLastLatency}
        <div class="flex flex-col items-end gap-1">
          <p class="text-right text-2xl font-semibold">
            {data.monitorLastLatency}
          </p>
          <p class="text-muted-foreground text-xs">
            {#if data.monitorValueDisplay}
              {data.monitorValueDisplay.label ?? $t("Value")} ({$t("Latest")})
            {:else}
              {$t("Latest Latency")}
            {/if}
          </p>
        </div>
      {/if}
    </div>
  </div>
  {#if showInlineEvents && data.ongoingIncidents && data.ongoingIncidents.length > 0}
    <div class="flex flex-col gap-3">
      {#each data.ongoingIncidents as incident, i (incident.id ?? i)}
        <div class=" rounded-3xl border p-3 sm:p-4">
          <IncidentItem {incident} />
        </div>
      {/each}
    </div>
  {/if}
  {#if showInlineEvents && data.ongoingMaintenances && data.ongoingMaintenances.length > 0}
    <div class="flex flex-col gap-3">
      {#each data.ongoingMaintenances as maintenance, i (maintenance.id ?? i)}
        <div class="rounded-3xl border p-3 sm:p-4">
          <MaintenanceItem {maintenance} />
        </div>
      {/each}
    </div>
  {/if}
  {#if showInlineEvents && data.upcomingMaintenances && data.upcomingMaintenances.length > 0}
    <div class="flex flex-col gap-3">
      {#each data.upcomingMaintenances as maintenance, i (maintenance.id ?? i)}
        <div class="rounded-3xl border p-3 sm:p-4">
          <MaintenanceItem {maintenance} />
        </div>
      {/each}
    </div>
  {/if}

  <!-- Calendar View (self-contained component with its own API call) -->
  <!-- A link to another monitor keeps this page, and the card fetches only on mount -->
  {#key data.monitorTag}
    <MonitorOverview
      monitorTag={data.monitorTag}
      maxDays={data.maxDays}
      groupTags={data.extendedTags || []}
      groupHiddenCount={data.groupHiddenCount}
      groupMemberDisplay={data.groupMemberDisplay}
      class="mb-4"
    />
  {/key}
</div>
