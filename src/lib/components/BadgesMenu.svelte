<script lang="ts">
  import * as Dialog from "$lib/components/ui/dialog/index.js";
  import CopyButton from "$lib/components/CopyButton.svelte";
  import GC from "$lib/global-constants.js";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";
  import { t } from "$lib/stores/i18n";
  import trackEvent from "$lib/beacon";
  import { Button } from "$lib/components/ui/button/index.js";

  import TrendingUp from "@lucide/svelte/icons/trending-up";
  import Percent from "@lucide/svelte/icons/percent";
  import Timer from "@lucide/svelte/icons/timer";
  import Copy from "@lucide/svelte/icons/copy";
  import Sticker from "@lucide/svelte/icons/sticker";
  import { page } from "$app/state";

  interface Props {
    protocol: string;
    domain: string;
  }

  let { protocol, domain }: Props = $props();
  let open = $state(false);
  let showMenu = $derived(
    page.route.id === "/(kener)/monitors/[monitor_tag]" &&
      !!page.params.monitor_tag &&
      page.data.monitorSharingOptions?.showShareBadgeMonitor &&
      page.data.subMenuOptions?.showShareBadgeMonitor
  );
  // Derived: a link from a group to a member changes the page without a new component
  let monitorTag = $derived(page.params.monitor_tag);
  // Set for a monitor whose value is not a latency; its name then replaces "latency" in the labels below
  let display = $derived(page.data.monitorValueDisplay);
  let valueName = $derived(display?.label ?? $t("Value"));
  let averageLabel = $derived(display ? `${valueName} (${$t("Average")})` : $t("Avg Latency"));
  let maximumLabel = $derived(display ? `${valueName} (${$t("Maximum")})` : $t("Max Latency"));
  let minimumLabel = $derived(display ? `${valueName} (${$t("Minimum")})` : $t("Min Latency"));

  function handleBadgeCopy(
    type: "status" | "uptime" | "latency_avg" | "latency_max" | "latency_min" | "dot" | "dot_ping"
  ) {
    trackEvent("badge_copied", { type, monitorTag });
  }

  // Badge URLs
  const badgeStatusUrl = $derived(
    protocol && domain ? `${protocol}//${domain}` + clientResolver(resolve, `/badge/${monitorTag}/status`) : ""
  );
  const badgeUptimeUrl = $derived(
    protocol && domain ? `${protocol}//${domain}` + clientResolver(resolve, `/badge/${monitorTag}/uptime`) : ""
  );
  const badgeLatencyAvgUrl = $derived(
    protocol && domain ? `${protocol}//${domain}` + clientResolver(resolve, `/badge/${monitorTag}/latency`) : ""
  );
  const badgeLatencyMaxUrl = $derived(
    protocol && domain
      ? `${protocol}//${domain}` + clientResolver(resolve, `/badge/${monitorTag}/latency?metric=maximum`)
      : ""
  );
  const badgeLatencyMinUrl = $derived(
    protocol && domain
      ? `${protocol}//${domain}` + clientResolver(resolve, `/badge/${monitorTag}/latency?metric=minimum`)
      : ""
  );
  const badgeDotUrl = $derived(
    protocol && domain ? `${protocol}//${domain}` + clientResolver(resolve, `/badge/${monitorTag}/dot`) : ""
  );
  const badgeDotPingUrl = $derived(
    protocol && domain
      ? `${protocol}//${domain}` + clientResolver(resolve, `/badge/${monitorTag}/dot?animate=ping`)
      : ""
  );
</script>

{#if showMenu}
  <Button
    variant="outline"
    class="bg-background/80 dark:bg-background/70 border-foreground/10 relative cursor-pointer rounded-full border shadow-none backdrop-blur-md"
    size="icon-sm"
    onclick={() => {
      open = true;
      trackEvent("badges_menu_opened", { source: "theme_plus" });
    }}
  >
    <Sticker />
  </Button>
{/if}
<Dialog.Root bind:open>
  <Dialog.Overlay class="backdrop-blur-[2px]" />
  <Dialog.Content class="max-w-md rounded-3xl">
    <Dialog.Header>
      <Dialog.Title>{$t("Badges")}</Dialog.Title>
      <Dialog.Description>{$t("Get badges for this monitor")}</Dialog.Description>
    </Dialog.Header>

    <div class="flex flex-col gap-6">
      <!-- Badges Section -->
      <div>
        <h3 class="mb-2 text-sm font-semibold">
          {$t("Badges")}
        </h3>
        <div class="flex flex-col gap-2">
          {#if badgeStatusUrl}
            <div class="flex items-center justify-between gap-2 rounded-3xl border px-2 py-1">
              <div class="flex items-center gap-2">
                <TrendingUp class="h-3 w-3" />
                <span class="text-xs font-medium">{$t("Status Badge")}</span>
              </div>
              <img src={badgeStatusUrl} alt="Status Badge" class="h-5" />

              <CopyButton
                variant="ghost"
                size="icon-sm"
                text={badgeStatusUrl}
                class="rounded-btn"
                onclick={() => handleBadgeCopy("status")}
              >
                <Copy />
              </CopyButton>
            </div>
          {/if}

          {#if badgeUptimeUrl}
            <div class="flex items-center justify-between gap-2 rounded-3xl border px-2 py-1">
              <div class="flex items-center gap-2">
                <Percent class="h-3 w-3" />
                <span class="text-xs font-medium">{$t("Uptime Badge")}</span>
              </div>
              <img src={badgeUptimeUrl} alt="Uptime Badge" class="h-5" />
              <CopyButton
                variant="ghost"
                size="icon-sm"
                text={badgeUptimeUrl}
                class="rounded-btn hover:bg-transparent"
                onclick={() => handleBadgeCopy("uptime")}
              >
                <Copy />
              </CopyButton>
            </div>
          {/if}

          {#if badgeLatencyAvgUrl}
            <div class="flex items-center justify-between gap-2 rounded-3xl border px-2 py-1">
              <div class="flex items-center gap-2">
                <Timer class="h-3 w-3" />
                <span class="text-xs font-medium wrap-anywhere">{averageLabel}</span>
              </div>
              <img src={badgeLatencyAvgUrl} alt={display ? averageLabel : "Avg Latency Badge"} class="h-5" />
              <CopyButton
                variant="ghost"
                size="icon-sm"
                text={badgeLatencyAvgUrl}
                class="rounded-btn"
                onclick={() => handleBadgeCopy("latency_avg")}
              >
                <Copy />
              </CopyButton>
            </div>
          {/if}

          {#if badgeLatencyMaxUrl}
            <div class="flex items-center justify-between gap-2 rounded-3xl border px-2 py-1">
              <div class="flex items-center gap-2">
                <Timer class="h-3 w-3" />
                <span class="text-xs font-medium wrap-anywhere">{maximumLabel}</span>
              </div>
              <img src={badgeLatencyMaxUrl} alt={display ? maximumLabel : "Max Latency Badge"} class="h-5" />
              <CopyButton
                variant="ghost"
                size="icon-sm"
                text={badgeLatencyMaxUrl}
                class="rounded-btn"
                onclick={() => handleBadgeCopy("latency_max")}
              >
                <Copy />
              </CopyButton>
            </div>
          {/if}

          {#if badgeLatencyMinUrl}
            <div class="flex items-center justify-between gap-2 rounded-3xl border px-2 py-1">
              <div class="flex items-center gap-2">
                <Timer class="h-3 w-3" />
                <span class="text-xs font-medium wrap-anywhere">{minimumLabel}</span>
              </div>
              <img src={badgeLatencyMinUrl} alt={display ? minimumLabel : "Min Latency Badge"} class="h-5" />
              <CopyButton
                variant="ghost"
                size="icon-sm"
                text={badgeLatencyMinUrl}
                class="rounded-btn"
                onclick={() => handleBadgeCopy("latency_min")}
              >
                <Copy />
              </CopyButton>
            </div>
          {/if}
        </div>
      </div>

      <!-- Live Status Section -->
      <div>
        <h3 class="mb-2 text-sm font-semibold">{$t("Live Status")}</h3>

        <div class="flex flex-row gap-2">
          {#if badgeDotUrl}
            <div class="flex items-center gap-2 rounded-3xl border px-2 py-1">
              <img src={badgeDotUrl} alt="Status Dot" class="h-4" />
              <span class="text-xs font-medium">{$t("Standard")}</span>
              <CopyButton
                variant="ghost"
                size="icon-sm"
                text={badgeDotUrl}
                class="rounded-btn"
                onclick={() => handleBadgeCopy("dot")}
              >
                <Copy />
              </CopyButton>
            </div>
          {/if}
          {#if badgeDotPingUrl}
            <div class="flex items-center gap-2 rounded-3xl border px-2 py-1">
              <img src={badgeDotPingUrl} alt="Status Dot Ping" class="h-4" />
              <span class="text-xs font-medium">{$t("Pinging")}</span>
              <CopyButton
                variant="ghost"
                size="icon-sm"
                text={badgeDotPingUrl}
                class="rounded-btn"
                onclick={() => handleBadgeCopy("dot_ping")}
              >
                <Copy />
              </CopyButton>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </Dialog.Content>
</Dialog.Root>
