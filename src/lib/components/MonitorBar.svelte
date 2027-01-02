<script lang="ts">
  import * as Item from "$lib/components/ui/item/index.js";
  import { Skeleton } from "$lib/components/ui/skeleton/index.js";
  import * as Avatar from "$lib/components/ui/avatar/index.js";
  import ICONS from "$lib/icons";
  import StatusBarCalendar from "$lib/components/StatusBarCalendar.svelte";
  import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get.js";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { formatDate } from "$lib/stores/datetime";
  import {
    BuildLatencyDisplay,
    ResolveMonitorLatencyDisplay,
    GetInitials,
    FormatServiceUrl,
    GetSslSecurityState,
    SslSecurityLabelKey,
    SslSecurityTextClass,
    FormatSslRemaining
  } from "$lib/clientTools.js";
  import { getSslNowMs } from "$lib/client/sslClock.svelte";
  import GroupMonitorPopover from "./GroupMonitorPopover.svelte";
  import type { GroupMemberDisplay } from "$lib/server/types/monitor";
  import type { PageSettingsLatencyDisplay } from "$lib/types/api";
  import { t } from "$lib/stores/i18n";
  import { page } from "$app/state";

  interface Props {
    tag: string;
    prefetchedData?: MonitorBarResponse;
    prefetchedError?: string;
    groupChildTags?: string[];
    groupHiddenCount?: number;
    groupMemberDisplay?: GroupMemberDisplay;
    days?: number;
    endOfDayTodayAtTz?: number;
    compact?: boolean;
    grid?: boolean;
    latencyDisplay?: PageSettingsLatencyDisplay;
  }

  let {
    tag,
    prefetchedData,
    prefetchedError,
    groupChildTags = [],
    groupHiddenCount = 0,
    groupMemberDisplay,
    days,
    endOfDayTodayAtTz,
    compact = false,
    grid = false,
    latencyDisplay
  }: Props = $props();
  let data = $derived(prefetchedData ?? null);
  let error = $derived(prefetchedError ?? null);
  let loading = $derived(!data && !error);
  let shown = $derived(ResolveMonitorLatencyDisplay(latencyDisplay));
  // The average alone is the bare value, as it was before the setting
  let averageOnly = $derived(shown.avg && !shown.current && !shown.min && !shown.max);
  // SSL rows show certificate details instead
  let latencyParts = $derived(
    data && data.monitorType !== "SSL" && !averageOnly
      ? BuildLatencyDisplay(
          shown,
          { current: data.currentLatency, avg: data.avgLatency, min: data.minLatency, max: data.maxLatency },
          { current: $t("now:"), avg: $t("avg:"), min: $t("min:"), max: $t("max:") }
        )
      : []
  );
  let showGroupPopover = $derived(
    groupChildTags.length + groupHiddenCount > 0 && typeof days === "number" && typeof endOfDayTodayAtTz === "number"
  );

  const STATUS_ICON = {
    UP: ICONS.UP,
    DOWN: ICONS.DOWN,
    DEGRADED: ICONS.DEGRADED,
    MAINTENANCE: ICONS.MAINTENANCE,
    NO_DATA: ICONS.MAINTENANCE
  } as const;

  const STATUS_STROKE = {
    UP: "stroke-up",
    DOWN: "stroke-down",
    DEGRADED: "stroke-degraded",
    MAINTENANCE: "stroke-maintenance",
    NO_DATA: "stroke-muted-foreground"
  } as const;
</script>

<div>
  {#if loading}
    <!-- Skeleton loader -->
    <Item.Root class="items-start sm:items-center">
      {#if !compact}
        <Item.Media variant="image">
          <Skeleton class="size-8 rounded" />
        </Item.Media>
      {/if}
      <Item.Content class="min-w-0 flex-1">
        <Skeleton class="mb-2 h-5 w-full" />
        <Skeleton class="h-4 w-full" />
      </Item.Content>
      <Item.Content class="order-3 w-full text-left sm:order-0 sm:w-auto sm:flex-none sm:text-center">
        <Skeleton class="h-8 w-full" />
      </Item.Content>
    </Item.Root>
    {#if !compact}
      <div class="mx-auto flex w-full flex-col gap-1 px-4">
        <div class="flex justify-end overflow-hidden rounded-full">
          {#each Array(54) as _, i (i)}
            <Skeleton
              class="h-4 w-4 shrink-0 {i === 0 ? 'rounded-tl-full rounded-bl-full' : ''} {i === 53
                ? 'rounded-tr-full rounded-br-full'
                : ''}"
            />
          {/each}
        </div>
        <div class="flex justify-end">
          <Skeleton class="h-3 w-32" />
        </div>
      </div>
    {/if}
  {:else if error}
    <!-- Error state -->
    <div class="text-destructive p-4 text-center">
      <p>Failed to load monitor: {error}</p>
    </div>
  {:else if data}
    <!-- Loaded state -->
    {@const StatusIcon = STATUS_ICON[data.currentStatus]}
    {@const sslNowMs = getSslNowMs()}
    {@const sslSecurity =
      data.monitorType === "SSL" ? GetSslSecurityState(data.sslExpiresAt, sslNowMs, data.sslTrusted) : null}
    {@const sslRemainingLive = data.monitorType === "SSL" ? FormatSslRemaining(data.sslExpiresAt, sslNowMs) : ""}
    <Item.Root class="items-start ">
      {#if !compact}
        <Item.Media variant="image" class="hidden sm:block">
          <Avatar.Root class="size-10">
            {#if data.image}
              <Avatar.Image src={clientResolver(resolve, data.image)} alt={data.name} class="  " />
            {/if}
            <Avatar.Fallback>{GetInitials(data.name)}</Avatar.Fallback>
          </Avatar.Root>
        </Item.Media>
      {/if}
      <Item.Content class="min-w-0 flex-1">
        <Item.Title class="w-full truncate">
          <a class="hover:underline" href={clientResolver(resolve, `/monitors/${tag}`)}>{data.name}</a>
        </Item.Title>
        {#if data.description}
          <Item.Description class="line-clamp-2 wrap-break-word">{data.description}</Item.Description>
        {/if}
        {#if data.externalUrl && !compact}
          <a
            class="text-muted-foreground hover:text-foreground block w-fit max-w-full truncate text-xs hover:underline"
            href={data.externalUrl}
            target="_blank"
            rel="noopener noreferrer">{FormatServiceUrl(data.externalUrl)}</a
          >
        {/if}
      </Item.Content>

      <Item.Content class="order-3 w-full text-left sm:order-0 sm:w-auto sm:flex-none sm:text-center">
        <Item.Title class="items-start text-2xl">
          {#if !latencyParts.length}
            <StatusIcon class="{STATUS_STROKE[data.currentStatus]} {grid ? 'mt-1 size-5' : 'mt-1.5 size-6'}" />
          {/if}
          <div class="flex flex-col items-start gap-1 sm:items-end">
            {#if data.monitorType === "SSL" && sslSecurity}
              <span
                class="{grid ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'} font-semibold {SslSecurityTextClass(
                  sslSecurity
                )}"
              >
                {$t(SslSecurityLabelKey(sslSecurity))}
              </span>
              <span class="text-muted-foreground text-right text-xs">
                <bdi>{$t("Time Remaining")}:</bdi> <bdi>{sslRemainingLive || "—"}</bdi>
              </span>
              {#if data.sslExpiresAt}
                <span class="text-muted-foreground text-right text-[10px] leading-tight sm:text-xs">
                  <bdi>{$t("Expires At")}:</bdi> <bdi>{$formatDate(data.sslExpiresAt, "MMMM d, yyyy HH:mm:ss")}</bdi>
                </span>
              {/if}
            {:else if latencyParts.length}
              <!-- The icon sits by the uptime, not at the far edge of the longer line below -->
              <span class="flex items-center gap-2 {grid ? 'text-base sm:text-lg' : 'text-lg sm:text-xl'}">
                <StatusIcon class="{STATUS_STROKE[data.currentStatus]} {grid ? 'size-5' : 'size-6'}" />
                {data.uptime}%
              </span>
              <span
                class="text-muted-foreground text-left text-xs sm:text-right {grid ? 'sm:max-w-32' : 'sm:max-w-56'}"
              >
                <!-- A line breaks between parts. bdi keeps a right-to-left label from reordering its number. -->
                {#each latencyParts as part, i (i)}
                  <span class="inline-block">
                    <bdi>{part.label}</bdi>
                    <bdi>{part.value}</bdi>{#if i < latencyParts.length - 1}&nbsp;·{/if}
                  </span>{" "}
                {/each}
              </span>
            {:else}
              <span class={grid ? "text-base sm:text-lg" : "text-lg sm:text-xl"}>{data.uptime}%</span>
              {#if averageOnly}
                <span class="text-muted-foreground text-right text-xs">
                  {data.avgLatency}
                </span>
              {/if}
            {/if}
          </div>
        </Item.Title>
      </Item.Content>
    </Item.Root>
    {#if !compact}
      <div class="mx-auto flex w-full flex-col gap-1 px-4">
        <StatusBarCalendar data={data.uptimeData} display={data.display} monitorTag={tag} barHeight={40} radius={8} />
        <div class="flex min-w-0 justify-between gap-3">
          <p class="text-muted-foreground min-w-0 truncate text-xs font-medium">
            {$formatDate(new Date(data.fromTimeStamp * 1000), page.data.dateAndTimeFormat.dateOnly)}
          </p>

          <p class="text-muted-foreground min-w-0 truncate text-right text-xs font-medium">
            {$formatDate(new Date(data.toTimeStamp * 1000), page.data.dateAndTimeFormat.dateOnly)}
          </p>
        </div>
      </div>
    {/if}
    {#if showGroupPopover}
      <div class="mt-2 flex justify-center gap-2 px-4">
        <GroupMonitorPopover
          tags={groupChildTags}
          hiddenCount={groupHiddenCount}
          days={days as number}
          endOfDayTodayAtTz={endOfDayTodayAtTz as number}
          display={groupMemberDisplay}
          compactMembers={compact && grid}
          {latencyDisplay}
        >
          {$t("Included Monitors (%count)", { count: String(groupChildTags.length + groupHiddenCount) })}
        </GroupMonitorPopover>
      </div>
    {/if}
  {/if}
</div>
