<script lang="ts">
  import { AreaChart, Area, LinearGradient } from "layerchart";
  import { curveMonotoneX } from "d3-shape";
  import { scaleTime } from "d3-scale";
  import * as Chart from "$lib/components/ui/chart/index.js";
  import { t } from "$lib/stores/i18n";
  import { FormatMonitorValue, IsReading, ValueDomain } from "$lib/clientTools";
  import type { MonitorValueDisplay } from "$lib/server/types/db";
  import { formatDate } from "$lib/stores/datetime";
  import { page } from "$app/state";

  interface ChartPoint {
    date: Date;
    /** null for a day without readings. */
    value: number | null;
  }

  interface Props {
    data: ChartPoint[];
    label?: string;
    height?: number;
    class?: string;
    display?: MonitorValueDisplay | null;
  }

  let { data, label = $t("Avg Latency"), height = 128, class: className = "", display = null }: Props = $props();

  // Chart config
  let chartConfig = $derived({
    value: {
      label: label,
      color: "var(--chart-1)"
    }
  } satisfies Chart.ChartConfig);

  // Leave out the days that have no value to show
  let chartData = $derived(data.filter((d): d is { date: Date; value: number } => IsReading(d.value, display)));
</script>

<div class="{className}  ">
  {#if chartData.length > 0}
    <Chart.Container config={chartConfig} class="w-full" style="height: {height}px;">
      <AreaChart
        data={chartData}
        x="date"
        xScale={scaleTime()}
        y="value"
        yDomain={ValueDomain(chartData.map((d) => d.value))}
        yNice
        axis="x"
        grid={false}
        series={[
          {
            key: "value",
            label: label,
            color: "var(--color-value)"
          }
        ]}
        props={{
          area: {
            curve: curveMonotoneX,
            "fill-opacity": 0.4,
            line: { class: "stroke-1" }
          },
          xAxis: {
            format: (d: Date) => $formatDate(d, "MMM d")
          }
        }}
      >
        {#snippet marks({ series, getAreaProps })}
          {#each series as s, i (s.key)}
            <LinearGradient stops={[s.color ?? "", "color-mix(in lch, " + s.color + " 10%, transparent)"]} vertical>
              {#snippet children({ gradient })}
                <Area {...getAreaProps(s, i)} fill={gradient} />
              {/snippet}
            </LinearGradient>
          {/each}
        {/snippet}
        {#snippet tooltip()}
          <Chart.Tooltip hideLabel>
            {#snippet formatter({ value, name, item })}
              <div class="flex w-full items-start gap-2">
                <div
                  style="--color-bg: {item.color}; --color-border: {item.color};"
                  class="mt-0.5 size-2.5 shrink-0 rounded-[2px] border-(--color-border) bg-(--color-bg)"
                ></div>
                <div class="flex flex-1 flex-col items-start justify-between gap-1 leading-none">
                  <span class="text-muted-foreground text-xs"
                    >{item.payload?.date
                      ? $formatDate(item.payload.date, page.data.dateAndTimeFormat.dateOnly)
                      : ""}</span
                  >
                  <div class="flex items-center gap-2">
                    <span class="text-foreground font-mono font-medium tabular-nums">
                      {FormatMonitorValue(Number(value), display)}
                    </span>
                  </div>
                </div>
              </div>
            {/snippet}
          </Chart.Tooltip>
        {/snippet}
      </AreaChart>
    </Chart.Container>
  {:else}
    <div class="flex items-center justify-center" style="height: {height}px;">
      <p class="text-muted-foreground text-sm">
        {display ? $t("No data available for this day") : $t("No latency data available for this day")}
      </p>
    </div>
  {/if}
</div>
