<script lang="ts">
  import { Checkbox } from "$lib/components/ui/checkbox/index.js";
  import { t } from "$lib/stores/i18n";

  interface Props {
    monitors: Array<{ tag: string; name: string }>;
    selected: string[] | null;
    disabled?: boolean;
    onChange?: () => void;
  }

  let { monitors, selected = $bindable(), disabled = false, onChange }: Props = $props();
</script>

<fieldset class="space-y-3" {disabled}>
  <legend class="text-sm font-medium">{$t("Monitors")}</legend>
  <label class="flex items-center gap-2 text-sm">
    <Checkbox
      checked={selected === null}
      {disabled}
      onCheckedChange={(checked) => {
        selected = checked === true ? null : [];
        onChange?.();
      }}
    />
    {$t("All monitors, including future monitors")}
  </label>
  {#if selected !== null}
    <div class="max-h-40 space-y-2 overflow-y-auto">
      {#each monitors as monitor (monitor.tag)}
        <label class="flex items-center gap-2 text-sm">
          <Checkbox
            checked={selected.includes(monitor.tag)}
            {disabled}
            onCheckedChange={(checked) => {
              if (selected !== null) {
                selected =
                  checked === true ? [...selected, monitor.tag] : selected.filter((tag) => tag !== monitor.tag);
                onChange?.();
              }
            }}
          />
          {monitor.name}
        </label>
      {/each}
    </div>
  {/if}
  <p class="text-muted-foreground text-xs">{$t("Global updates are always included.")}</p>
</fieldset>
