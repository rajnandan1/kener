<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { setMode } from "mode-watcher";
  import { resolve } from "$app/paths";
  import StatusBarCalendar from "$lib/components/StatusBarCalendar.svelte";
  import { Skeleton } from "$lib/components/ui/skeleton/index.js";
  import type { MonitorBarResponse } from "$lib/server/api-server/monitor-bar/get";
  import { t } from "$lib/stores/i18n";
  import clientResolver from "$lib/client/resolver.js";
  import { FormatSslRemaining, GetSslSecurityState, SslSecurityLabelKey, SslSecurityTextClass } from "$lib/clientTools";
  import { getEndOfDayAtTz } from "$lib/client/datetime";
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
  let sslFetchedValidExpiry = $state<number | null>(null);
  let sslRefetchedExpiry = $state<number | null>(null);
  let sslSettledTick = $state<number | null>(null);

  const localTz = $derived(data.localTz || "UTC");

  // Display values from API response
  let displayUptime = $derived(overviewData?.uptime ?? "--");
  let displayAvgLatency = $derived(overviewData?.avgLatency ?? "--");
  let displayData = $derived(overviewData?.uptimeData ?? []);
  let isSslMonitor = $derived(overviewData?.monitorType === "SSL");
  let sslExpiresAt = $derived(overviewData?.sslExpiresAt ?? null);
  let sslNowMs = $derived(isSslMonitor ? getSslNowMs() : Date.now());
  let sslSecurity = $derived(
    isSslMonitor ? GetSslSecurityState(sslExpiresAt, sslNowMs, overviewData?.sslTrusted) : null
  );
  let sslRemaining = $derived(isSslMonitor ? FormatSslRemaining(sslExpiresAt, sslNowMs) : "");

  function applyOverviewData(next: MonitorBarResponse, startedAtMs: number) {
    const exp = next.sslExpiresAt ?? null;
    const wasKnownValid = exp !== null && sslFetchedValidExpiry === exp;
    overviewData = next;
    sslFetchedValidExpiry = typeof exp === "number" && (exp > startedAtMs || wasKnownValid) ? exp : null;
  }

  function monitorBarUrl(endOfDay = data.endOfDayTodayAtTz) {
    const query = `?tag=${encodeURIComponent(data.monitorTag)}&endOfDayTodayAtTz=${endOfDay}&days=${data.days}&timezone=${encodeURIComponent(localTz)}`;
    return clientResolver(resolve, "/dashboard-apis/monitor-bar") + query;
  }

  async function fetchData() {
    const startedAtMs = Date.now();
    loading = true;
    error = null;

    try {
      const response = await fetch(monitorBarUrl());

      if (!response.ok) {
        throw new Error("Monitor not found");
      }

      applyOverviewData(await response.json(), startedAtMs);
    } catch (e) {
      console.error("Failed to fetch monitor data:", e);
      error = e instanceof Error ? e.message : "Failed to load data";
    } finally {
      loading = false;
    }
  }

  // Unless the response carries a new expiry, sslRefetchedExpiry is released and
  // sslSettledTick holds the retry until a later clock tick.
  async function refreshSslMetadata(targetExpiry: number) {
    const startedAtMs = Date.now();
    let applied = false;
    try {
      const response = await fetch(monitorBarUrl(getEndOfDayAtTz(localTz)));
      if (response.ok) {
        applyOverviewData(await response.json(), startedAtMs);
        applied = true;
      }
    } catch (e) {
      console.error("Failed to refresh SSL monitor data:", e);
    } finally {
      if (sslRefetchedExpiry === targetExpiry && (!applied || sslExpiresAt === targetExpiry)) {
        sslSettledTick = sslNowMs;
        sslRefetchedExpiry = null;
      }
    }
  }

  onMount(() => {
    if (data.theme) {
      setMode(data.theme === "dark" ? "dark" : "light");
    }
    fetchData();
  });

  $effect(() => {
    if (
      !loading &&
      isSslMonitor &&
      sslExpiresAt !== null &&
      sslFetchedValidExpiry === sslExpiresAt &&
      sslRefetchedExpiry !== sslExpiresAt &&
      sslSettledTick !== sslNowMs &&
      sslNowMs >= sslExpiresAt
    ) {
      const targetExpiry = sslExpiresAt;
      sslRefetchedExpiry = targetExpiry;
      untrack(() => {
        void refreshSslMetadata(targetExpiry);
      });
    }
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
        <div class="flex items-center gap-2">
          <span class={SslSecurityTextClass(sslSecurity)}>{$t(SslSecurityLabelKey(sslSecurity))}</span>
          <span class="text-muted-foreground font-medium">·</span>
          <span class="text-foreground">{displayUptime}% {$t("Uptime")}</span>
        </div>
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
    <StatusBarCalendar data={displayData} monitorTag={data.monitorTag} barHeight={30} radius={4} disableClick={true} />
  {/if}
</div>
