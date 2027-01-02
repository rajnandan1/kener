<script lang="ts">
  import { Button } from "$lib/components/ui/button/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import * as Select from "$lib/components/ui/select/index.js";
  import * as Dialog from "$lib/components/ui/dialog/index.js";
  import SaveIcon from "@lucide/svelte/icons/save";
  import Loader from "@lucide/svelte/icons/loader";
  import PlayIcon from "@lucide/svelte/icons/play";
  import type { MonitorRecord } from "$lib/server/types/db.js";
  import type { GroupMonitorTypeData, MonitoringResult } from "$lib/server/types/monitor.js";
  import type { MonitorValueDisplay } from "$lib/server/types/db.js";
  import type { DockerConnectionDefaults } from "$lib/types/docker.js";
  import { MONITOR_TYPES, type MonitorType } from "$lib/types/monitor.js";
  import { toast } from "svelte-sonner";
  import { ResolveGroupMemberDisplay, FormatMonitorValue } from "$lib/clientTools";
  import {
    GROUP_MIN_TIMEOUT_MS,
    IsTypeSettingsValid,
    isGroupLatencyCalculation,
    monitorTypeLabels
  } from "./typeSettings.js";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  // Type-specific components
  import {
    MonitorApi,
    MonitorPing,
    MonitorTcp,
    MonitorDns,
    MonitorSsl,
    MonitorSql,
    MonitorHeartbeat,
    MonitorGroup,
    MonitorGamedig,
    MonitorNone,
    MonitorGrpc,
    MonitorPrometheus,
    MonitorDocker
  } from "../types/index.js";

  interface Props {
    monitor: MonitorRecord;
    // Dynamic per-monitor-type payload (parsed JSON). Keep as any so it can be bound into
    // the various strongly-typed type editors (API/PING/HEARTBEAT/etc.) without TS errors.
    typeData: any;
    availableMonitors: MonitorRecord[];
    dockerDefaults: DockerConnectionDefaults;
  }

  let { monitor = $bindable(), typeData = $bindable(), availableMonitors, dockerDefaults }: Props = $props();

  function createDefaultGroupTypeData(): GroupMonitorTypeData {
    return {
      monitors: [],
      executionDelay: GROUP_MIN_TIMEOUT_MS,
      latencyCalculation: "AVG",
      memberDisplay: "DRAWER"
    };
  }

  function normalizeGroupTypeData(raw: unknown): GroupMonitorTypeData {
    const candidate = (raw ?? {}) as Record<string, unknown>;
    const monitors = Array.isArray(candidate.monitors)
      ? (candidate.monitors as Array<{ tag?: string; weight?: number }>).reduce<Array<{ tag: string; weight: number }>>(
          (acc, monitor) => {
            if (monitor && typeof monitor.tag === "string" && monitor.tag.trim().length > 0) {
              const weight = typeof monitor.weight === "number" && Number.isFinite(monitor.weight) ? monitor.weight : 0;
              acc.push({ tag: monitor.tag, weight });
            }
            return acc;
          },
          []
        )
      : [];

    const latencyCalculation = isGroupLatencyCalculation(candidate.latencyCalculation)
      ? candidate.latencyCalculation
      : "AVG";

    const executionDelay =
      typeof candidate.executionDelay === "number" &&
      Number.isFinite(candidate.executionDelay) &&
      candidate.executionDelay >= GROUP_MIN_TIMEOUT_MS
        ? candidate.executionDelay
        : GROUP_MIN_TIMEOUT_MS;

    return {
      monitors,
      latencyCalculation,
      executionDelay,
      memberDisplay: ResolveGroupMemberDisplay(candidate.memberDisplay)
    };
  }

  if (monitor.monitor_type === "GROUP") {
    typeData = normalizeGroupTypeData(typeData);
  }

  const storedHeartbeatSecret = typeData?.secretString;
  const storedProxy = typeData?.proxy;
  // A stored URL can arrive masked as ********, which is not a URL. The server puts the real one back on save.
  const storedUrl = typeData?.url;
  const storedTokenUrl = typeData?.token_request?.url;
  const storedConnectionString = typeData?.connectionString;

  let savingType = $state(false);
  let testingMonitor = $state(false);
  let testResult = $state<(MonitoringResult & { display?: MonitorValueDisplay | null }) | null>(null);

  const isTypeSettingsValid = $derived(
    IsTypeSettingsValid(monitor.monitor_type, typeData, {
      secretString: storedHeartbeatSecret,
      proxy: storedProxy,
      url: storedUrl,
      tokenUrl: storedTokenUrl,
      connectionString: storedConnectionString
    })
  );
  // A new monitor is tested only with settings that Create Monitor accepts, so this check takes no stored values.
  // The test of a saved monitor runs its saved settings, whatever the form holds.
  const incompleteDraft = $derived(!monitor.id && !IsTypeSettingsValid(monitor.monitor_type, typeData));
  // A new heartbeat monitor has no tag or secret on the server, so no signal can reach it yet.
  const canTest = $derived(
    !!monitor.monitor_type &&
      monitor.monitor_type !== "NONE" &&
      !incompleteDraft &&
      (!!monitor.id || monitor.monitor_type !== "HEARTBEAT")
  );

  async function saveTypeSettings() {
    savingType = true;

    try {
      const payload = {
        ...monitor,
        type_data: JSON.stringify(typeData)
      };

      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "storeMonitorData", data: payload })
      });

      const result = await response.json();
      if (result.error) {
        toast.error(result.error);
      } else {
        toast.success("Monitor type settings saved successfully");
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to save monitor type settings";
      toast.error(message);
    } finally {
      savingType = false;
    }
  }

  function failedTest(message = "Failed to test monitor"): MonitoringResult {
    return { error_message: message, status: "NO_DATA", latency: 0, type: "error" };
  }

  // An older test can answer after a newer one started
  let latestTest = 0;

  async function testMonitor() {
    if (!canTest) return;

    const test = ++latestTest;
    // The page keeps this card when it moves from a saved monitor to the new one
    const tested = monitor;
    const isCurrent = () => test === latestTest && tested === monitor;
    testingMonitor = true;
    testResult = null;
    try {
      const payload = monitor.id
        ? { monitor_id: monitor.id }
        : {
            monitor_type: monitor.monitor_type,
            type_data: typeData,
            cron: monitor.cron || undefined,
            monitor_settings_json: monitor.monitor_settings_json
          };
      const response = await fetch(clientResolver(resolve, "/manage/api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "testMonitor",
          data: payload
        })
      });

      const result = await response.json();
      // Every check result has a status. A refused request has only `error`, and a type with no check returns null.
      if (isCurrent()) testResult = result?.status ? result : failedTest(result?.error);
    } catch (e) {
      if (isCurrent()) testResult = failedTest();
    } finally {
      // A test of a monitor that the page left is over too
      if (test === latestTest) testingMonitor = false;
    }
  }
</script>

<Card.Root>
  <Card.Header>
    <Card.Title>Monitor Type Configuration</Card.Title>
    <Card.Description>Configure how this monitor checks your service</Card.Description>
  </Card.Header>
  <Card.Content class="space-y-4">
    <div class="flex flex-col gap-2">
      <Label for="monitor-type">Monitor Type</Label>
      <Select.Root
        type="single"
        value={monitor.monitor_type}
        onValueChange={(v) => {
          if (v) {
            monitor.monitor_type = v as MonitorType;
            typeData = v === "GROUP" ? createDefaultGroupTypeData() : {};
          }
        }}
      >
        <Select.Trigger id="monitor-type" class="w-full">
          {monitorTypeLabels[monitor.monitor_type as MonitorType]}
        </Select.Trigger>
        <Select.Content>
          {#each MONITOR_TYPES as type (type)}
            <Select.Item value={type}>{monitorTypeLabels[type]}</Select.Item>
          {/each}
        </Select.Content>
      </Select.Root>
    </div>

    <div class="border-t pt-4">
      {#if monitor.monitor_type === "API"}
        <MonitorApi bind:data={typeData} />
      {:else if monitor.monitor_type === "PING"}
        <MonitorPing bind:data={typeData} />
      {:else if monitor.monitor_type === "TCP"}
        <MonitorTcp bind:data={typeData} />
      {:else if monitor.monitor_type === "DNS"}
        <MonitorDns bind:data={typeData} />
      {:else if monitor.monitor_type === "SSL"}
        <MonitorSsl bind:data={typeData} />
      {:else if monitor.monitor_type === "SQL"}
        <MonitorSql bind:data={typeData} />
      {:else if monitor.monitor_type === "HEARTBEAT"}
        <MonitorHeartbeat bind:data={typeData} tag={monitor.tag} />
      {:else if monitor.monitor_type === "GROUP"}
        <MonitorGroup bind:data={typeData} {availableMonitors} tag={monitor.tag} />
      {:else if monitor.monitor_type === "GAMEDIG"}
        <MonitorGamedig bind:data={typeData} />
      {:else if monitor.monitor_type === "GRPC"}
        <MonitorGrpc bind:data={typeData} />
      {:else if monitor.monitor_type === "PROMETHEUS"}
        <MonitorPrometheus bind:data={typeData} />
      {:else if monitor.monitor_type === "DOCKER"}
        <MonitorDocker bind:data={typeData} defaults={dockerDefaults} monitorId={monitor.id} />
      {:else if monitor.monitor_type === "NONE"}
        <MonitorNone bind:data={typeData} />
      {/if}
    </div>
  </Card.Content>
  <Card.Footer class=" flex justify-between gap-2">
    <Dialog.Root
      onOpenChange={(e) => {
        if (e) testMonitor();
      }}
    >
      <Dialog.Trigger>
        {#snippet child({ props })}
          <Button
            {...props}
            variant="secondary"
            disabled={!canTest}
            aria-describedby={incompleteDraft || (!monitor.id && monitor.monitor_type === "HEARTBEAT")
              ? "test-blocked"
              : undefined}
          >
            <PlayIcon class="size-4" />
            Test Monitor
          </Button>
        {/snippet}
      </Dialog.Trigger>
      <Dialog.Content>
        <Dialog.Header>
          <Dialog.Title>
            {#if testingMonitor}
              Running Test
            {:else if testResult}
              Test Result
            {:else}
              Test Monitor
            {/if}
          </Dialog.Title>
        </Dialog.Header>
        <div class="kener-manage flex flex-col justify-center gap-2">
          {#if testingMonitor}
            <div class="flex flex-col items-center gap-2 py-8">
              <Loader class="size-8 animate-spin" />
              <p class="text-muted-foreground mt-4 text-center">Please wait while the test is being performed...</p>
            </div>
          {:else if testResult}
            <div class="mt-4 flex flex-col gap-4">
              {#if testResult.error_message}
                <div class="bg-destructive/10 text-destructive rounded-md p-3 text-sm font-medium">
                  {testResult.error_message}
                </div>
              {/if}
              <div class="grid grid-cols-2 gap-4">
                <div class="rounded-lg border p-4 text-center">
                  <div class="text-muted-foreground text-xs uppercase">Status</div>
                  <div class="mt-1 text-2xl font-bold text-{testResult.status.toLowerCase()}">
                    {testResult.status}
                  </div>
                </div>
                <div class="rounded-lg border p-4 text-center">
                  <div class="text-muted-foreground text-xs uppercase">
                    {testResult.display?.unit === undefined
                      ? `${testResult.display?.label ?? "Latency"} (milliseconds)`
                      : (testResult.display.label ?? "Value")}
                  </div>
                  <div class="mt-1 truncate text-2xl font-bold">
                    {testResult.latency == null
                      ? "-"
                      : testResult.display?.unit !== undefined
                        ? FormatMonitorValue(testResult.latency, testResult.display)
                        : testResult.latency}
                  </div>
                </div>
              </div>
              {#if monitor.monitor_type === "SSL" && testResult.expiry_at}
                <div class="rounded-lg border p-4 text-center">
                  <div class="text-muted-foreground text-xs uppercase">Expires At</div>
                  <div class="mt-1 text-sm font-semibold break-all">
                    {new Date(testResult.expiry_at).toLocaleString(undefined, {
                      year: "numeric",
                      month: "long",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit"
                    })}
                  </div>
                </div>
              {/if}
              {#if monitor.monitor_type === "SSL" && (testResult.issuer_cn || testResult.issuer_o)}
                <div class="grid grid-cols-2 gap-4">
                  <div class="rounded-lg border p-4 text-center">
                    <div class="text-muted-foreground text-xs uppercase">Issued By (CN)</div>
                    <div class="mt-1 text-sm font-semibold break-all">
                      {testResult.issuer_cn || "—"}
                    </div>
                  </div>
                  <div class="rounded-lg border p-4 text-center">
                    <div class="text-muted-foreground text-xs uppercase">Issued By (O)</div>
                    <div class="mt-1 text-sm font-semibold break-all">
                      {testResult.issuer_o || "—"}
                    </div>
                  </div>
                </div>
              {/if}
              <div class="flex justify-end">
                <Button variant="outline" size="sm" onclick={testMonitor} disabled={testingMonitor}>
                  <PlayIcon class="size-3" />
                  Run Test Again
                </Button>
              </div>
            </div>
          {/if}
        </div>
      </Dialog.Content>
    </Dialog.Root>

    {#if monitor.id}
      <Button onclick={saveTypeSettings} disabled={savingType || !isTypeSettingsValid}>
        {#if savingType}
          <Loader class="size-4 animate-spin" />
        {:else}
          <SaveIcon class="size-4" />
        {/if}
        Save Monitor Type Settings
      </Button>
    {:else}
      <p class="text-muted-foreground self-center text-right text-xs">
        {#if monitor.monitor_type === "HEARTBEAT"}
          <span id="test-blocked">You can test a heartbeat monitor after you create it.</span>
        {:else if incompleteDraft}
          <span id="test-blocked">To test this monitor, complete these settings.</span>
        {/if}
        To save these settings, click Create Monitor in General Settings.
      </p>
    {/if}
  </Card.Footer>
</Card.Root>
