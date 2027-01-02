<script lang="ts">
  import { onMount } from "svelte";
  import { setMode } from "mode-watcher";
  import { resolve } from "$app/paths";
  import StatusBarCalendar from "$lib/components/StatusBarCalendar.svelte";
  import { Skeleton } from "$lib/components/ui/skeleton/index.js";
  import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
  import { t } from "$lib/stores/i18n";
  import clientResolver from "$lib/client/resolver.js";
  import { FormatSslRemaining, GetSslSecurityState, SslSecurityLabelKey, SslSecurityTextClass } from "$lib/clientTools";
  import { getSslNowMs } from "$lib/client/sslClock.svelte";
  interface Props {
    data: {
      monitorTag: string;
      days: number;
      endOfDayTodayAtTz: number;
      theme: string;
      localTz: string;
    };
  }

  let { data }: Props = $props();

  // State
  let loading = $state(true);
  let overviewData = $state<MonitorBarResponse | null>(null);
  let error = $state<string | null>(null);

  const localTz = $derived(data.localTz || "UTC");

  // Display values from API response
  let displayUptime = $derived(overviewData?.uptime ?? "--");
  let displayAvgLatency = $derived(overviewData?.avgLatency ?? "--");
  let displayData = $derived(overviewData?.uptimeData ?? []);
  let display = $derived(overviewData?.display ?? null);
  // An SSL monitor with a value display shows that value, like any other monitor
  let showSslStats = $derived(overviewData?.monitorType === "SSL" && !display);

  async function fetchData() {
    loading = true;
    error = null;

    try {
      const url = `?tag=${data.monitorTag}&endOfDayTodayAtTz=${data.endOfDayTodayAtTz}&days=${data.days}&timezone=${encodeURIComponent(data.localTz)}`;
      const response = await fetch(clientResolver(resolve, "/dashboard-apis/monitor-bar") + url);

      if (!response.ok) {
        throw new Error("Monitor not found");
      }

      overviewData = await response.json();
    } catch (e) {
      console.error("Failed to fetch monitor data:", e);
      error = e instanceof Error ? e.message : "Failed to load data";
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    if (data.theme) {
      setMode(data.theme === "dark" ? "dark" : "light");
    }
    fetchData();
  });
</script>

<div class="flex flex-col gap-2 p-2">
  {#if loading}
    <!-- Loading skeleton -->
    <div class="flex items-center justify-between">
      <Skeleton class="h-4 w-20" />
      <Skeleton class="h-4 w-24" />
    </div>
    <Skeleton class="h-7.5 w-full rounded" />
  {:else if error}
    <div class="text-muted-foreground text-xs">
      {$t("Failed to load data")}
    </div>
  {:else}
    <!-- Stats row -->
    <div class="flex items-center justify-between text-xs font-semibold">
      {#if showSslStats}
        {@const sslNowMs = getSslNowMs()}
        {@const sslSecurity = GetSslSecurityState(overviewData?.sslExpiresAt, sslNowMs, overviewData?.sslTrusted)}
        <!-- The row must not wrap in the fixed iframe height, so only the two word labels can be cut -->
        <span class="text-foreground shrink-0">
          <span class={SslSecurityTextClass(sslSecurity)}>{$t(SslSecurityLabelKey(sslSecurity))}</span>
          · {displayUptime}%
        </span>
        <span class="text-foreground min-w-0 truncate pl-1" title={$t("Uptime")}>{$t("Uptime")}</span>
        <span class="text-muted-foreground ml-auto shrink-0 pl-2 font-medium">
          {FormatSslRemaining(overviewData?.sslExpiresAt, sslNowMs) || "—"}
        </span>
        <span class="text-muted-foreground min-w-0 truncate pl-1 font-medium" title={$t("Time Remaining")}>
          {$t("Time Remaining")}
        </span>
      {:else}
        <span class="text-foreground">{displayUptime}% {$t("Uptime")}</span>
        {#if !!displayAvgLatency && displayAvgLatency !== "--"}
          <span
            class={display ? "min-w-0 flex-1 truncate pl-2 text-right" : ""}
            title={display ? (display.label ?? $t("Value")) : undefined}
          >
            {displayAvgLatency}
            {display ? `${display.label ?? $t("Value")} (${$t("Average")})` : $t("Avg Latency")}
          </span>
        {/if}
      {/if}
    </div>

    <!-- Status bar calendar -->
    <StatusBarCalendar
      data={displayData}
      {display}
      monitorTag={data.monitorTag}
      barHeight={30}
      radius={4}
      disableClick={true}
    />
  {/if}
</div>
