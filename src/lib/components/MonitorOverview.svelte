<script lang="ts">
  import { untrack } from "svelte";
  import * as Card from "$lib/components/ui/card/index.js";
  import { Skeleton } from "$lib/components/ui/skeleton/index.js";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";
  import StatusBarCalendar from "$lib/components/StatusBarCalendar.svelte";
  import LatencyTrendChart from "$lib/components/LatencyTrendChart.svelte";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import ArrowUp from "@lucide/svelte/icons/arrow-up";
  import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
  import type { GroupMemberDisplay } from "$lib/server/types/monitor";
  import { Button } from "$lib/components/ui/button";
  import { t } from "$lib/stores/i18n";
  import { selectedTimezone } from "$lib/stores/timezone";
  import { getEndOfDayAtTz } from "$lib/client/datetime";
  import { formatDate } from "$lib/stores/datetime";
  import { requestMonitorBar, clearMonitorBarCache, clearMonitorBarCacheForTag } from "$lib/client/monitor-bar-client";
  import * as Popover from "$lib/components/ui/popover/index.js";
  import * as ToggleGroup from "$lib/components/ui/toggle-group/index.js";
  import GroupMonitorPopover from "$lib/components/GroupMonitorPopover.svelte";
  import { page } from "$app/state";
  import { FormatSslRemaining, GetSslSecurityState, SslSecurityLabelKey, SslSecurityTextClass } from "$lib/clientTools";
  import { getSslNowMs } from "$lib/client/sslClock.svelte";

  interface Props {
    monitorTag: string;
    monitorType?: string;
    class?: string;
    maxDays?: number;
    groupTags?: string[];
    groupMemberDisplay?: GroupMemberDisplay;
  }

  let {
    monitorTag,
    monitorType,
    class: className = "",
    maxDays = 90,
    groupTags = [],
    groupMemberDisplay
  }: Props = $props();

  // State
  let loading = $state(true);
  let overviewData = $state<MonitorBarResponse | null>(null);
  let error = $state<string | null>(null);
  let sslFetchedValidExpiry = $state<number | null>(null);
  // Expired expiry still awaiting a renewed certificate; responses without metadata keep it pending.
  let sslPendingRenewal = $state<number | null>(null);
  let sslRefreshing = $state(false);
  let sslSettledTick = $state<number | null>(null);

  // All possible day range options (ascending)
  const allDayOptions = [1, 7, 14, 30, 60, 90];

  // Filter options up to maxDays, always include maxDays itself
  let dayOptions = $derived.by(() => {
    const filtered = allDayOptions.filter((d) => d <= maxDays);
    if (!filtered.includes(maxDays)) {
      filtered.push(maxDays);
    }
    // Sort descending for dropdown display
    filtered.sort((a, b) => b - a);
    return filtered.map((d) => ({
      days: d,
      text: `${d} ${d === 1 ? $t("Day") : $t("Days")}`
    }));
  });

  // Default to maxDays (first item since sorted descending)
  let selectedDayIndex = $state(0);
  let selectedDays = $derived(dayOptions[selectedDayIndex]?.days ?? maxDays);
  let endOfDayTodayAtTz = $derived(getEndOfDayAtTz($selectedTimezone));

  // Latency metric toggle: "average" | "maximum" | "minimum"
  let latencyMetric = $state("average");

  // Display values from API response (already formatted as strings)
  let displayUptime = $derived(overviewData?.uptime ?? "--");

  let displayAvgLatency = $derived(overviewData?.avgLatency ?? "--");
  let displayMaxLatency = $derived(overviewData?.maxLatency ?? "--");
  let displayMinLatency = $derived(overviewData?.minLatency ?? "--");
  let isSslMonitor = $derived((monitorType ?? overviewData?.monitorType) === "SSL");
  let sslExpiresAt = $derived(overviewData?.sslExpiresAt ?? null);
  let sslNowMs = $derived(isSslMonitor ? getSslNowMs() : Date.now());
  let sslRemaining = $derived(isSslMonitor ? FormatSslRemaining(sslExpiresAt, sslNowMs) : "");
  let sslSecurity = $derived(
    isSslMonitor ? GetSslSecurityState(sslExpiresAt, sslNowMs, overviewData?.sslTrusted) : null
  );
  let sslIssuer = $derived(
    isSslMonitor
      ? [overviewData?.issuerCn && `CN=${overviewData.issuerCn}`, overviewData?.issuerO && `O=${overviewData.issuerO}`]
          .filter(Boolean)
          .join(", ")
      : ""
  );

  // Data for calendar/chart comes directly from API
  let displayData = $derived(overviewData?.uptimeData ?? []);

  // Latency metric label map
  const metricLabels: Record<string, string> = {
    average: $t("Avg Latency"),
    maximum: $t("Max Latency"),
    minimum: $t("Min Latency")
  };

  // Transform uptimeData into chart-ready points based on selected metric
  let latencyChartData = $derived.by(() => {
    if (!displayData) return [];
    return displayData.map((d) => ({
      date: new Date(d.ts * 1000),
      value: latencyMetric === "maximum" ? d.maxLatency : latencyMetric === "minimum" ? d.minLatency : d.avgLatency
    }));
  });

  let latencyChartLabel = $derived(metricLabels[latencyMetric] ?? metricLabels.average);

  function applyOverviewData(next: MonitorBarResponse, startedAtMs: number) {
    const exp = next.sslExpiresAt ?? null;
    const wasKnownValid = exp !== null && sslFetchedValidExpiry === exp;
    overviewData = next;
    sslFetchedValidExpiry = typeof exp === "number" && (exp > startedAtMs || wasKnownValid) ? exp : null;
    if (typeof exp === "number" && exp > startedAtMs) sslPendingRenewal = null;
  }

  // Fetch data with days parameter
  let latestRequest = 0;
  async function fetchData(tag: string, days: number, endOfDay: number, tz: string) {
    const request = ++latestRequest;
    const startedAtMs = Date.now();
    loading = true;
    error = null;

    try {
      const data = await requestMonitorBar(tag, days, endOfDay, tz);
      if (request === latestRequest) applyOverviewData(data, startedAtMs);
    } catch (e) {
      console.error("Failed to fetch monitor data:", e);
      if (request === latestRequest) error = e instanceof Error ? e.message : "Failed to load data";
    } finally {
      if (request === latestRequest) loading = false;
    }
  }

  // Runs only when idle and does not increment latestRequest. sslSettledTick holds the next
  // attempt until a later clock tick while the renewal is still pending.
  async function refreshSslMetadata() {
    clearMonitorBarCacheForTag(monitorTag);
    const tz = $selectedTimezone;
    const days = dayOptions[selectedDayIndex]?.days ?? maxDays;
    const request = latestRequest;
    const startedAtMs = Date.now();
    try {
      const next = await requestMonitorBar(monitorTag, days, getEndOfDayAtTz(tz), tz);
      if (request === latestRequest) {
        error = null;
        applyOverviewData(next, startedAtMs);
      }
    } catch (e) {
      console.error("Failed to refresh SSL monitor data:", e);
    } finally {
      sslSettledTick = sslNowMs;
      sslRefreshing = false;
    }
  }

  // Handle dropdown selection
  function handleDayChange(index: number) {
    if (index !== selectedDayIndex) {
      selectedDayIndex = index;
      // Evict cache so the new range fetches fresh data
      clearMonitorBarCache();
      const tz = $selectedTimezone;
      fetchData(monitorTag, dayOptions[index].days, getEndOfDayAtTz(tz), tz);
    }
  }

  // Fetch on mount and re-fetch when monitorTag or timezone changes
  let previousTag: string | null = null;
  $effect(() => {
    const tag = monitorTag;
    const tz = $selectedTimezone;

    untrack(() => {
      const tagChanged = previousTag !== null && previousTag !== tag;
      previousTag = tag;
      // Evict this monitor's session cache so navigation or timezone switches reflect same-day renewals
      clearMonitorBarCacheForTag(tag);
      if (tagChanged) {
        selectedDayIndex = 0;
        overviewData = null;
        sslFetchedValidExpiry = null;
        sslPendingRenewal = null;
        sslSettledTick = null;
      }
      const days = dayOptions[selectedDayIndex]?.days ?? maxDays;
      fetchData(tag, days, getEndOfDayAtTz(tz), tz);
    });
  });

  $effect(() => {
    if (loading || !isSslMonitor || sslRefreshing || sslSettledTick === sslNowMs) return;
    const justExpired =
      sslExpiresAt !== null && sslFetchedValidExpiry === sslExpiresAt && sslNowMs >= sslExpiresAt ? sslExpiresAt : null;
    const targetExpiry = sslPendingRenewal ?? justExpired;
    if (targetExpiry === null) return;
    sslPendingRenewal = targetExpiry;
    sslRefreshing = true;
    untrack(() => {
      void refreshSslMetadata();
    });
  });
</script>

<Card.Root class="bg-background rounded-3xl shadow-none {className}">
  <Card.Header class="pb-2">
    <div class="flex items-center justify-between">
      <div>
        <Card.Title class="text-base font-medium">{dayOptions[selectedDayIndex]?.text ?? dayOptions[0].text}</Card.Title
        >
        <Card.Description class="text-xs">
          {isSslMonitor ? $t("Status history") : $t("Status history and latency trend")}
        </Card.Description>
      </div>
      {#if !loading && overviewData}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger class="cursor-pointer">
            {#snippet child({ props })}
              <Button {...props} variant="outline" class="rounded-btn cursor-pointer gap-1 text-xs" size="sm">
                {dayOptions[selectedDayIndex]?.text ?? dayOptions[0].text}
                <ChevronDown class="size-4" />
              </Button>
            {/snippet}
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end">
            <DropdownMenu.Label>{$t("Select Range")}</DropdownMenu.Label>
            <DropdownMenu.Group>
              {#each dayOptions as option, i (option.days)}
                <DropdownMenu.Item
                  class="cursor-pointer text-xs {selectedDayIndex === i ? 'bg-secondary' : ''}"
                  onclick={() => handleDayChange(i)}
                >
                  {option.text}
                </DropdownMenu.Item>
              {/each}
            </DropdownMenu.Group>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      {/if}
    </div>
  </Card.Header>
  <Card.Content class="space-y-4">
    {#if loading}
      <!-- Loading skeleton -->
      <div class="space-y-4">
        <div class="flex gap-4">
          <Skeleton class="h-16 flex-1 rounded-lg" />
          <Skeleton class="h-16 flex-1 rounded-lg" />
        </div>
        <Skeleton class="h-10 w-full rounded-lg" />
        <div class="flex justify-between">
          <Skeleton class="h-4 w-24" />
          <Skeleton class="h-4 w-24" />
        </div>
        <Skeleton class="h-32 w-full rounded-lg" />
      </div>
    {:else if error}
      <!-- Error state -->
      <div class="py-12 text-center">
        <p class="text-muted-foreground">{error}</p>
      </div>
    {:else if overviewData}
      <!-- Stats Summary -->
      <div class="flex items-start justify-between gap-4">
        <div class="flex flex-1 flex-col items-start gap-1">
          {#if isSslMonitor && sslSecurity}
            <p class="text-2xl font-semibold {SslSecurityTextClass(sslSecurity)}">
              {$t(SslSecurityLabelKey(sslSecurity))}
            </p>
            <p class="text-muted-foreground text-sm font-medium">
              {$t("Time Remaining")}: {sslRemaining || "—"}
            </p>
            {#if sslExpiresAt}
              <p class="text-muted-foreground text-xs">
                {$t("Expires At")}: {$formatDate(sslExpiresAt, "MMMM d, yyyy HH:mm:ss")}
              </p>
            {/if}
            {#if sslIssuer}
              <p class="text-muted-foreground text-xs">
                {$t("Issued By")}: {sslIssuer}
              </p>
            {/if}
          {:else}
            <p class="text-2xl font-semibold">{displayUptime}%</p>
            <p class="text-muted-foreground text-sm font-medium">{$t("Uptime")}</p>
          {/if}
        </div>
        {#if isSslMonitor && sslSecurity}
          <div class="flex flex-col items-end gap-1 text-right">
            <p class="text-2xl font-semibold">{displayUptime}%</p>
            <p class="text-muted-foreground text-sm font-medium">{$t("Uptime")}</p>
          </div>
        {/if}
      </div>

      <!-- Status Bar Calendar -->
      <div class="flex flex-col gap-1">
        <StatusBarCalendar data={displayData} {monitorTag} barHeight={40} radius={8} />

        <!-- Date labels -->
        <div class="flex justify-between">
          <p class="text-muted-foreground text-xs font-medium">
            {#if displayData.length > 0}
              {$formatDate(displayData[0].ts, page.data.dateAndTimeFormat.dateOnly)}
            {/if}
          </p>
          <p class="text-muted-foreground text-xs font-medium">
            {#if displayData.length > 0}
              {$formatDate(displayData[displayData.length - 1].ts, page.data.dateAndTimeFormat.dateOnly)}
            {/if}
          </p>
        </div>
      </div>
      <!-- Add group GroupMonitorPopover here -->
      {#if groupTags.length > 0}
        <div class="flex justify-center">
          <GroupMonitorPopover tags={groupTags} days={selectedDays} {endOfDayTodayAtTz} display={groupMemberDisplay}>
            {$t("Included Monitors (%count)", { count: String(groupTags.length) })}
            {#if groupMemberDisplay !== "INLINE"}
              <ArrowUp class="size-3" />
            {/if}
          </GroupMonitorPopover>
        </div>
      {/if}

      <!-- Latency Chart -->
      {#if !isSslMonitor}
        <div class="pt-2">
          <p class="text-muted-foreground mb-2 text-sm font-medium">
            {$t("Latency Trend")}
            <Popover.Root>
              <Popover.Trigger class="text-foreground cursor-pointer underline">{latencyChartLabel}</Popover.Trigger>
              <Popover.Content class="flex w-fit flex-col gap-2">
                <p class="text-muted-foreground text-xs font-medium">
                  {$t("Select latency metric to display")}
                </p>
                <ToggleGroup.Root
                  type="single"
                  spacing={2}
                  size="sm"
                  value={latencyMetric}
                  onValueChange={(v) => {
                    if (v) latencyMetric = v;
                  }}
                  class="flex justify-between"
                >
                  <ToggleGroup.Item value="average" aria-label="Average latency">{$t("Avg Latency")}</ToggleGroup.Item>
                  <ToggleGroup.Item value="maximum" aria-label="Maximum latency">{$t("Max Latency")}</ToggleGroup.Item>
                  <ToggleGroup.Item value="minimum" aria-label="Minimum latency">{$t("Min Latency")}</ToggleGroup.Item>
                </ToggleGroup.Root>
              </Popover.Content>
            </Popover.Root>
          </p>

          <!-- Latency Stats -->
          <div class="mb-3 flex justify-between gap-4">
            <div class="flex flex-col items-start gap-1">
              <p class="text-lg font-semibold">{displayMinLatency}</p>
              <p class="text-muted-foreground text-xs">{$t("Minimum Latency")}</p>
            </div>
            <div class="flex flex-col items-center gap-1">
              <p class="text-lg font-semibold">{displayAvgLatency}</p>
              <p class="text-muted-foreground text-xs">{$t("Average Latency")}</p>
            </div>
            <div class="flex flex-col items-end gap-1">
              <p class="text-lg font-semibold">{displayMaxLatency}</p>
              <p class="text-muted-foreground text-xs">{$t("Maximum Latency")}</p>
            </div>
          </div>

          <LatencyTrendChart data={latencyChartData} label={latencyChartLabel} height={128} />
        </div>
      {/if}
    {/if}
  </Card.Content>
</Card.Root>
