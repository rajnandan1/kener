<script lang="ts">
  import * as Tooltip from "$lib/components/ui/tooltip/index.js";
  import MonitorDayDetail from "./MonitorDayDetail.svelte";

  interface Props {
    open?: boolean;
    monitorTag: string;
    selectedDay: { timestamp: number; end: number; status: string } | null;
  }

  let { open = $bindable(true), monitorTag, selectedDay }: Props = $props();
</script>

<Tooltip.Provider>
  <MonitorDayDetail bind:open {monitorTag} {selectedDay} />
</Tooltip.Provider>
