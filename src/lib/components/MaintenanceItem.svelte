<script lang="ts">
  import * as Item from "$lib/components/ui/item/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import * as Popover from "$lib/components/ui/popover/index.js";
  import * as Avatar from "$lib/components/ui/avatar/index.js";
  import { Badge } from "$lib/components/ui/badge/index.js";
  import STATUS_ICON from "$lib/icons";
  import { t } from "$lib/stores/i18n";
  import { formatDate, formatDuration } from "$lib/stores/datetime";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { GetInitials } from "$lib/clientTools.js";
  import type { MaintenanceEventsMonitorList } from "$lib/server/types/db";
  import { SveltePurify } from "@humanspeak/svelte-purify";
  import mdToHTML from "$lib/marked";
  import { slide } from "svelte/transition";
  import { page } from "$app/state";

  interface Props {
    maintenance: MaintenanceEventsMonitorList;
    class?: string;
    hideMonitors?: boolean;
    showUpdates?: boolean;
    showSummary?: boolean;
  }

  let {
    maintenance,
    class: className = "",
    hideMonitors = false,
    showUpdates = true,
    showSummary = true
  }: Props = $props();
  // Check if maintenance is ongoing (current time is between start and end)
  const isOngoing = $derived(() => {
    const now = Date.now() / 1000;
    return now >= maintenance.start_date_time && now <= maintenance.end_date_time;
  });
  const isEmbedded = page.route.id?.includes("(embed)");
  const target = isEmbedded ? "_blank" : "_self";
</script>

<Item.Root class="items-start p-0 {className} sm:items-center">
  <Item.Content class="min-w-0 flex-1">
    <div class="flex flex-col items-start justify-start gap-0.5">
      <span class="text-muted-foreground text-xs font-medium uppercase">
        {$t("maintenance")}
      </span>
      <span class="text-xs font-medium text-{maintenance.status.toLowerCase()}">{$t(maintenance.status)}</span>
      <Item.Title class="min-w-0 text-base wrap-break-word break-all">
        <a {target} class="hover:underline" href={clientResolver(resolve, `/maintenances/${maintenance.id}`)}
          >{maintenance.title}</a
        >
      </Item.Title>
    </div>

    {#if maintenance.description}
      <div
        class="prose prose-sm dark:prose-invert text-muted-foreground mt-1 max-w-none min-w-0 overflow-x-auto text-sm wrap-break-word"
      >
        <SveltePurify html={mdToHTML(maintenance.description)} />
      </div>
    {/if}

    {#if maintenance.monitors && maintenance.monitors.length > 0 && !hideMonitors}
      <div class="flex flex-wrap gap-2">
        {#each maintenance.monitors as monitor}
          <Popover.Root>
            <Popover.Trigger disabled={isEmbedded}>
              <Badge
                variant="outline"
                class="border-{monitor.monitor_impact.toLowerCase()}   max-w-full cursor-pointer rounded-none border-0 border-b px-0 text-sm font-normal wrap-anywhere whitespace-normal"
              >
                {monitor.monitor_name}
              </Badge>
            </Popover.Trigger>
            <Popover.Content class="w-64">
              <div class="flex flex-col gap-3">
                <div class="flex items-center gap-3">
                  <Avatar.Root>
                    {#if monitor.monitor_image}
                      <Avatar.Image src={clientResolver(resolve, monitor.monitor_image)} alt={monitor.monitor_name} />
                    {/if}
                    <Avatar.Fallback>{GetInitials(monitor.monitor_name)}</Avatar.Fallback>
                  </Avatar.Root>
                  <div class="flex flex-col">
                    <span class="font-medium">{monitor.monitor_name}</span>
                    <span class="text-muted-foreground text-xs">{monitor.monitor_tag}</span>
                  </div>
                </div>
                <div class="flex items-center justify-between">
                  <Badge variant="outline" class="text-{monitor.monitor_impact.toLowerCase()}">
                    {$t(monitor.monitor_impact)}
                  </Badge>
                  <Button
                    variant="outline"
                    class="rounded-btn"
                    size="icon-sm"
                    href={clientResolver(resolve, `/monitors/${monitor.monitor_tag}`)}
                  >
                    <ArrowRight class="size-3" />
                  </Button>
                </div>
              </div>
            </Popover.Content>
          </Popover.Root>
        {/each}
      </div>
    {/if}

    <Item.Description
      class="mt-2 flex w-full flex-col gap-2 text-xs font-medium sm:flex-row sm:items-center sm:justify-between"
    >
      <span class="max-w-full rounded-full border px-3 py-2 wrap-break-word">
        {$formatDate(maintenance.start_date_time, page.data.dateAndTimeFormat.datePlusTime)}
      </span>
      <span class="relative w-full text-center sm:flex-1">
        <span
          class="absolute top-0 bottom-0 left-1/2 border-l sm:top-1/2 sm:right-0 sm:bottom-auto sm:left-0 sm:border-t sm:border-l-0"
        ></span>
        <span class="bg-background relative rounded-full px-0 py-1 sm:px-2">
          {$formatDuration(maintenance.start_date_time, maintenance.end_date_time)}
        </span>
      </span>
      <span class="max-w-full rounded-full border px-3 py-2 wrap-break-word">
        {$formatDate(maintenance.end_date_time, page.data.dateAndTimeFormat.datePlusTime)}
      </span>
    </Item.Description>
    {#if showSummary && maintenance.updates.length > 0}
      <div class="my-2 grid grid-cols-1 gap-4 text-xs font-medium sm:grid-cols-3">
        <div
          class="text-muted-foreground bg-secondary flex items-center justify-between gap-2 rounded-full border p-2 px-4 sm:col-start-3"
        >
          <span>{maintenance.updates.length} {$t("Updates")}</span>
          <Button
            variant="outline"
            size="icon-sm"
            class="rounded-btn -mr-2 {isEmbedded ? 'hidden' : ''}"
            aria-label={$t("Updates")}
            aria-expanded={showUpdates}
            onclick={() => (showUpdates = !showUpdates)}
          >
            <ArrowRight class={`transition-transform duration-200 ${showUpdates ? "rotate-90" : ""}`} />
          </Button>
        </div>
      </div>
      {#if showUpdates}
        <div transition:slide={{ duration: 220 }} class="flex flex-col gap-4">
          {#each maintenance.updates as update (update.id)}
            <div class="flex flex-col gap-2 border-b pb-4 last:border-b-0 last:pb-0">
              <span class="text-muted-foreground text-xs">
                {$formatDate(update.posted_at, page.data.dateAndTimeFormat.datePlusTime)}
              </span>
              <div
                class="prose prose-sm dark:prose-invert max-w-none min-w-0 overflow-x-auto wrap-break-word"
                style="font-size: 14px;"
              >
                <SveltePurify html={mdToHTML(update.message)} />
              </div>
            </div>
          {/each}
        </div>
      {/if}
    {/if}
  </Item.Content>
</Item.Root>
