<script lang="ts">
  import { getAdminI18n } from "$lib/admin-i18n/context";
  const { t: adminT } = getAdminI18n();

  import { Input } from "$lib/components/ui/input/index.js";
  import { Label } from "$lib/components/ui/label/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import Copy from "@lucide/svelte/icons/copy";
  import * as InputGroup from "$lib/components/ui/input-group/index.js";
  import clientResolve from "$lib/client/resolver.js";
  import { resolve } from "$app/paths";
  import type { HeartbeatMonitorTypeData } from "$lib/server/types/monitor";
  import randomName from "@scaleway/random-name";
  import CopyButton from "$lib/components/CopyButton.svelte";
  import { Badge } from "$lib/components/ui/badge";
  import { HEARTBEAT_SECRET_RULE, IsValidHeartbeatSecret } from "$lib/anywhere";

  let { data = $bindable(), tag = "" }: { data: HeartbeatMonitorTypeData; tag?: string } = $props();

  if (!data.degradedRemainingMinutes) data.degradedRemainingMinutes = 5;
  if (!data.downRemainingMinutes) data.downRemainingMinutes = 10;
  const storedSecret = data.secretString;
  if (!data.secretString) refreshSecret();

  const secretValid = $derived(data.secretString === storedSecret || IsValidHeartbeatSecret(data.secretString));

  let heartbeatUrl = $derived(
    tag
      ? window.location.origin + clientResolve(resolve, `/ext/heartbeat/${tag}/${data.secretString}`)
      : $adminT("Save the monitor first to get the heartbeat URL")
  );

  function refreshSecret() {
    data.secretString = randomName() + "-" + randomName();
  }
</script>

<div class="space-y-4">
  <div class="grid grid-cols-2 gap-4">
    {#if data.disableDegraded !== true}
      <div class="flex flex-col">
        <InputGroup.Root>
          <InputGroup.Addon>
            <InputGroup.Text>
              <span class="text-degraded">{$adminT("DEGRADED")}</span>
              {$adminT("if no heartbeat received for")}
            </InputGroup.Text>
          </InputGroup.Addon>
          <InputGroup.Input
            class="text-right"
            id="hb-degraded"
            bind:value={data.degradedRemainingMinutes}
            placeholder="5"
          />
          <InputGroup.Addon align="inline-end">
            <InputGroup.Text>{$adminT("minutes")}</InputGroup.Text>
          </InputGroup.Addon>
        </InputGroup.Root>
        <p class="text-muted-foreground mt-1 text-xs">
          {$adminT("Mark as DEGRADED if no heartbeat received for this many minutes")}
        </p>
      </div>
    {/if}
    <div class="flex flex-col">
      <InputGroup.Root>
        <InputGroup.Addon>
          <InputGroup.Text>
            <span class="text-down">{$adminT("DOWN")}</span>
            {$adminT("if no heartbeat received for")}
          </InputGroup.Text>
        </InputGroup.Addon>
        <InputGroup.Input class="text-right" id="hb-down" bind:value={data.downRemainingMinutes} placeholder="10" />
        <InputGroup.Addon align="inline-end">
          <InputGroup.Text>{$adminT("minutes")}</InputGroup.Text>
        </InputGroup.Addon>
      </InputGroup.Root>
      <p class="text-muted-foreground mt-1 text-xs">
        {$adminT("Mark as DOWN if no heartbeat received for this many minutes")}
      </p>
    </div>
  </div>

  <div class="flex items-start gap-3 rounded-lg border p-4">
    <Checkbox
      id="hb-skip-degraded"
      checked={data.disableDegraded === true}
      onCheckedChange={(checked) => (data.disableDegraded = checked)}
    />
    <div class="grid gap-1.5 leading-none">
      <Label for="hb-skip-degraded" class="cursor-pointer">{$adminT("Skip DEGRADED")}</Label>
      <p class="text-muted-foreground text-sm">{$adminT("A late heartbeat goes from UP straight to DOWN.")}</p>
    </div>
  </div>

  <div class="flex flex-col gap-2">
    <Label for="hb-secret">{$adminT("Heartbeat secret")} <span class="text-destructive">*</span></Label>
    <div>
      <InputGroup.Root>
        <InputGroup.Input
          id="hb-secret"
          bind:value={data.secretString}
          aria-invalid={!secretValid}
          aria-describedby="hb-secret-rule"
        />
        <InputGroup.Addon align="inline-end">
          <InputGroup.Button variant="secondary" onclick={refreshSecret}>{$adminT("New URL")}</InputGroup.Button>
        </InputGroup.Addon>
      </InputGroup.Root>
      <p id="hb-secret-rule" class={["mt-1 text-xs", secretValid ? "text-muted-foreground" : "text-destructive"]}>
        {$adminT(String(HEARTBEAT_SECRET_RULE ?? ""))}
      </p>
    </div>
  </div>

  <div class="flex flex-col gap-2">
    <Label for="hb-url">{$adminT("Heartbeat URL")}</Label>
    <div>
      <div class="flex items-center gap-2">
        <InputGroup.Root>
          <InputGroup.Addon>
            <InputGroup.Text>
              <Badge>{$adminT("GET | POST")}</Badge>
            </InputGroup.Text>
          </InputGroup.Addon>
          <InputGroup.Input class="text-muted-foreground" id="hb-url" value={heartbeatUrl} readonly />
          <InputGroup.Addon align="inline-end">
            <CopyButton variant="ghost" size="icon-sm" text={heartbeatUrl}>
              <Copy class="size-4" />
            </CopyButton>
          </InputGroup.Addon>
        </InputGroup.Root>
      </div>
      <p class="text-muted-foreground mt-1 text-xs">
        {$adminT("Send a GET or POST request to this URL to record a heartbeat")}
      </p>
    </div>
  </div>
</div>
