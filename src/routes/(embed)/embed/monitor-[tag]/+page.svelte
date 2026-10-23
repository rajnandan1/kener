<script lang="ts">
  import { onMount } from "svelte";
  import { setMode } from "mode-watcher";
  import { resolve } from "$app/paths";
  import StatusBarCalendar from "$lib/components/StatusBarCalendar.svelte";
  import { Skeleton } from "$lib/components/ui/skeleton/index.js";
  import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
  import { t } from "$lib/stores/i18n";
  import clientResolver from "$lib/client/resolver.js";
  import {
    FormatSslRemaining,
    GetSslSecurityState,
    SslSecurityLabelKey,
    SslSecurityTextClass,
  } from "$lib/clientTools";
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
  let isSslMonitor = $derived(overviewData?.monitorType === "SSL");
  let sslNowMs = $derived(isSslMonitor ? getSslNowMs() : Date.now());
  let sslSecurity = $derived(
    isSslMonitor ? GetSslSecurityState(overviewData?.sslExpiresAt, sslNowMs, overviewData?.sslTrusted) : null,
  );
  let sslRemaining = $derived(isSslMonitor ? FormatSslRemaining(overviewData?.sslExpiresAt, sslNowMs) : "");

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
      {#if isSslMonitor && sslSecurity}
        <span class={SslSecurityTextClass(sslSecurity)}>{$t(SslSecurityLabelKey(sslSecurity))}</span>
        <span class="text-muted-foreground font-medium">
          {$t("Time Remaining")}: {sslRemaining || "—"}
        </span>
      {:else}
        <span class="text-foreground">{displayUptime}% {$t("Uptime")}</span>
        {#if displayAvgLatency !== "--"}
          <span class="">{displayAvgLatency} {$t("Avg Latency")}</span>
        {/if}
      {/if}
    </div>

    <!-- Status bar calendar -->
    <StatusBarCalendar
      data={displayData}
      monitorTag={data.monitorTag}
      monitorType={overviewData?.monitorType}
      barHeight={30}
      radius={4}
      disableClick={true}
    />
  {/if}
</div>
