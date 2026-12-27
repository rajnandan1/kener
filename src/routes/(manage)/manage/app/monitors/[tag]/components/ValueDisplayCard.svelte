<script lang="ts">
  import { Button } from "$lib/components/ui/button/index.js";
  import * as Card from "$lib/components/ui/card/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Switch } from "$lib/components/ui/switch/index.js";
  import SaveIcon from "@lucide/svelte/icons/save";
  import Loader from "@lucide/svelte/icons/loader";
  import type { MonitorRecord } from "$lib/server/types/db.js";
  import { ResolveMonitorValueDisplay } from "$lib/clientTools";
  import { toast } from "svelte-sonner";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";

  interface Props {
    monitor: MonitorRecord;
    typeData: Record<string, unknown>;
  }

  let { monitor = $bindable(), typeData }: Props = $props();

  const stored = ResolveMonitorValueDisplay(monitor.monitor_settings_json);
  let label = $state(stored?.label ?? "");
  let notTime = $state(stored?.unit !== undefined);
  let unit = $state(stored?.unit ?? "");
  let decimals = $state<number | null>(stored?.decimals ?? null);
  let saving = $state(false);

  const isDecimalsValid = $derived(
    !notTime || decimals === null || (Number.isInteger(decimals) && decimals >= 0 && decimals <= 6)
  );

  async function save() {
    saving = true;

    try {
      let existingSettings: Record<string, unknown> = {};
      try {
        existingSettings = JSON.parse(monitor.monitor_settings_json || "{}");
      } catch {
        existingSettings = {};
      }

      // The resolver trims the fields and returns null when nothing is set
      const valueDisplay = ResolveMonitorValueDisplay({
        value_display: { label, ...(notTime && { unit, decimals }) }
      });
      // JSON.stringify leaves out an undefined value_display
      const monitorSettingsJson = JSON.stringify({ ...existingSettings, value_display: valueDisplay ?? undefined });

      const payload = {
        ...monitor,
        type_data: JSON.stringify(typeData),
        monitor_settings_json: monitorSettingsJson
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
        monitor.monitor_settings_json = monitorSettingsJson;
        toast.success("Value display saved successfully");
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to save value display";
      toast.error(message);
    } finally {
      saving = false;
    }
  }
</script>

<Card.Root>
  <Card.Header>
    <Card.Title>Value Display</Card.Title>
    <Card.Description>Name the value of this monitor and give it a unit on the status page</Card.Description>
  </Card.Header>
  <Card.Content class="space-y-6">
    <div class="flex flex-col gap-2">
      <Label for="value-display-label">Label</Label>
      <Input id="value-display-label" bind:value={label} maxlength={64} placeholder="Response time" />
      <p class="text-muted-foreground text-xs">Replaces "latency" in the texts of this monitor</p>
    </div>

    <div class="flex items-center justify-between gap-4">
      <div class="space-y-0.5">
        <Label for="value-display-not-time">The value is not a time</Label>
        <p class="text-muted-foreground text-xs">Off: the value is in milliseconds and shows as ms, s, m, or h</p>
      </div>
      <Switch id="value-display-not-time" bind:checked={notTime} />
    </div>

    {#if notTime}
      <div class="grid gap-4 sm:grid-cols-2">
        <div class="flex flex-col gap-2">
          <Label for="value-display-unit">Unit</Label>
          <Input id="value-display-unit" bind:value={unit} maxlength={16} placeholder="°C" />
          <p class="text-muted-foreground text-xs">Empty: a number without a unit</p>
        </div>
        <div class="flex flex-col gap-2">
          <Label for="value-display-decimals">Decimals</Label>
          <Input
            id="value-display-decimals"
            type="number"
            min="0"
            max="6"
            step="1"
            bind:value={decimals}
            placeholder="Up to 2"
            aria-invalid={!isDecimalsValid}
          />
          <p class="text-muted-foreground text-xs">A whole number from 0 to 6. Empty: at most 2</p>
        </div>
      </div>
    {/if}
  </Card.Content>
  <Card.Footer class="flex justify-end">
    <Button onclick={save} disabled={saving || !isDecimalsValid}>
      {#if saving}
        <Loader class="size-4 animate-spin" />
      {:else}
        <SaveIcon class="size-4" />
      {/if}
      Save Value Display
    </Button>
  </Card.Footer>
</Card.Root>
