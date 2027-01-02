<!-- Test-only: MinuteGrid needs the Tooltip.Provider that app layouts supply. -->
<script lang="ts">
  import type { ComponentProps } from "svelte";
  import * as Tooltip from "$lib/components/ui/tooltip/index.js";
  import MinuteGrid from "./MinuteGrid.svelte";

  let props: ComponentProps<typeof MinuteGrid> = $props();
</script>

<Tooltip.Provider>
  <MinuteGrid {...props} />
</Tooltip.Provider>
