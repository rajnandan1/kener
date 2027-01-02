<script lang="ts">
  import { onMount } from "svelte";
  import { mode } from "mode-watcher";
  import { page } from "$app/state";
  import {
    CollapseStatusCounts,
    FormatMonitorValue,
    GetStatusColor,
    GetStatusSummary,
    IsReading
  } from "$lib/clientTools";
  import MonitorDayDetail from "$lib/components/MonitorDayDetail.svelte";
  import type { TimestampStatusCount } from "$lib/server/types/db";
  import type { MonitorValueDisplay } from "$lib/server/types/db";
  import { t } from "$lib/stores/i18n";
  import { formatDate } from "$lib/stores/datetime";
  import { selectedTimezone } from "$lib/stores/timezone";
  import { getEndOfDayAtTz } from "$lib/client/datetime";
  import trackEvent from "$lib/beacon";
  import {
    GetStatusBarGeometry,
    GetStatusBarIndexAt,
    GetStatusBarStart,
    ResolveStatusBarLayout,
    ResolveStatusBarStyle,
    type StatusBarLayout,
    type StatusBarStyle
  } from "$lib/statusBarLayout";

  interface Props {
    data: TimestampStatusCount[];
    monitorTag: string;
    barHeight?: number;
    radius?: number;
    class?: string;
    disableClick?: boolean;
    // Overrides the site setting, e.g. for the preview in Manage → Customizations
    layout?: StatusBarLayout;
    barStyle?: StatusBarStyle;
    display?: MonitorValueDisplay | null;
  }

  let {
    data,
    monitorTag,
    barHeight = 40,
    radius = 8,
    class: className = "",
    disableClick = false,
    layout,
    barStyle,
    display = null
  }: Props = $props();

  // Canvas state
  let canvas = $state<HTMLCanvasElement | null>(null);
  let container = $state<HTMLDivElement | null>(null);
  let tooltipEl = $state<HTMLDivElement | null>(null);
  let canvasWidth = $state(0);
  let hoveredBar = $state<{ index: number; x: number; data: TimestampStatusCount } | null>(null);
  let mounted = $state(false);
  let dpr = $state(1);
  let resizeObserver: ResizeObserver | null = null;

  // Calculate clamped tooltip position to prevent overflow
  let tooltipStyle = $derived.by(() => {
    if (!hoveredBar || !tooltipEl) {
      return `left: 0px; bottom: ${barHeight + 16}px; opacity: 0;`;
    }

    const tooltipWidth = tooltipEl.offsetWidth;
    const halfTooltip = tooltipWidth / 2;
    const padding = 4; // Small padding from edges

    // Clamp position so tooltip stays within container
    let left = hoveredBar.x;
    const minLeft = halfTooltip + padding;
    const maxLeft = canvasWidth - halfTooltip - padding;

    if (left < minLeft) {
      left = minLeft;
    } else if (left > maxLeft) {
      left = maxLeft;
    }

    return `left: ${left}px; bottom: ${barHeight + 16}px;`;
  });

  // Dialog state for day detail
  let dialogOpen = $state(false);
  let selectedDay = $state<{ timestamp: number; end: number; status: string } | null>(null);

  // Colors from page data
  const siteColors = $derived(
    mode.current === "dark"
      ? (page.data.siteStatusColorsDark ?? page.data.siteStatusColors)
      : page.data.siteStatusColors
  );
  const colorUp = $derived(siteColors?.UP || "#22c55e");
  const colorDown = $derived(siteColors?.DOWN || "#ef4444");
  const colorDegraded = $derived(siteColors?.DEGRADED || "#eab308");
  const colorMaintenance = $derived(siteColors?.MAINTENANCE || "#3b82f6");

  // Joined strip or separated bars, set in Manage → Customizations → Status Bars
  const barLayout = $derived(layout ?? ResolveStatusBarLayout(page.data.barLayout));
  const dayStyle = $derived(barStyle ?? ResolveStatusBarStyle(page.data.barStyle));
  // Bar width, gap and corner radius for the current canvas width and screen
  const geometry = $derived(GetStatusBarGeometry(canvasWidth, data?.length ?? 0, barLayout, dpr));

  // Track hovered index separately for efficient redraw
  let hoveredIndex = $state<number | null>(null);

  // Helper to draw a rounded rect path (only rounds specified corners)
  function roundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    r: number,
    roundLeft: boolean,
    roundRight: boolean
  ) {
    const tl = roundLeft ? r : 0;
    const bl = roundLeft ? r : 0;
    const tr = roundRight ? r : 0;
    const br = roundRight ? r : 0;

    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + width - tr, y);
    if (tr) ctx.arcTo(x + width, y, x + width, y + tr, tr);
    else ctx.lineTo(x + width, y);
    ctx.lineTo(x + width, y + height - br);
    if (br) ctx.arcTo(x + width, y + height, x + width - br, y + height, br);
    else ctx.lineTo(x + width, y + height);
    ctx.lineTo(x + bl, y + height);
    if (bl) ctx.arcTo(x, y + height, x, y + height - bl, bl);
    else ctx.lineTo(x, y + height);
    ctx.lineTo(x, y + tl);
    if (tl) ctx.arcTo(x, y, x + tl, y, tl);
    else ctx.lineTo(x, y);
    ctx.closePath();
  }

  function drawBars(highlightIndex: number | null = null) {
    if (!canvas || canvasWidth === 0 || !mounted || !data || data.length === 0) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Add padding for scale effect
    const padding = 4;
    const totalHeight = barHeight + padding * 2;

    // Scale canvas for high-DPI displays
    const scaledWidth = Math.floor(canvasWidth * dpr);
    const scaledHeight = Math.floor(totalHeight * dpr);

    canvas.width = scaledWidth;
    canvas.height = scaledHeight;
    ctx.scale(dpr, dpr);

    const { gap, cornerRadius: barCornerRadius } = geometry;
    const noDataColor = mode.current === "dark" ? "#27272a" : "#e4e4e7";
    const roundedGap = Math.round(gap);
    const statusColors: Record<string, string> = {
      UP: colorUp,
      DOWN: colorDown,
      DEGRADED: colorDegraded,
      MAINTENANCE: colorMaintenance
    };

    // Clear canvas
    ctx.clearRect(0, 0, canvasWidth, totalHeight);

    // Draw each bar
    for (let i = 0; i < data.length; i++) {
      // Same rounded edges as GetStatusBarIndexAt, so drawing and hover agree
      const x = GetStatusBarStart(i, geometry);
      const nextX = GetStatusBarStart(i + 1, geometry);
      const roundedBarWidth = Math.max(0, nextX - x - roundedGap);
      const barItem = data[i];
      const total = barItem.countOfUp + barItem.countOfDown + barItem.countOfDegraded + barItem.countOfMaintenance;

      // Calculate scale and opacity based on hover
      let scale = 1;
      let opacity = 1;
      if (highlightIndex !== null) {
        if (i === highlightIndex) {
          scale = 1.15;
          opacity = 1;
        } else if (i === highlightIndex - 1 || i === highlightIndex + 1) {
          scale = 1.08;
          opacity = 0.9;
        } else {
          scale = 1;
          opacity = 0.5;
        }
      }

      ctx.globalAlpha = opacity;

      // Calculate scaled dimensions
      const scaledBarHeight = barHeight * scale;
      const yOffset = padding + (barHeight - scaledBarHeight) / 2;

      // Determine if this bar needs rounded corners
      const isFirst = i === 0;
      const isLast = i === data.length - 1;
      const cornerRadius = radius * scale;

      // Separated bars: round every bar on its own.
      // Joined bars: only round the outer ends of the strip (first/last bar).
      ctx.save();
      if (barLayout === "SEPARATED") {
        // Rounding makes some bars a pixel narrower than the average, so cap the radius per drawn bar
        const drawnCornerRadius = Math.min(barCornerRadius, roundedBarWidth / 2, scaledBarHeight / 2);
        roundedRectPath(ctx, x, yOffset, roundedBarWidth, scaledBarHeight, drawnCornerRadius, true, true);
        ctx.clip();
      } else if (isFirst || isLast) {
        roundedRectPath(ctx, x, yOffset, roundedBarWidth, scaledBarHeight, cornerRadius, isFirst, isLast);
        ctx.clip();
      }

      if (total === 0 || dayStyle === "FULL") {
        ctx.fillStyle = statusColors[CollapseStatusCounts(barItem)] ?? noDataColor;
        ctx.fillRect(x, yOffset, roundedBarWidth, scaledBarHeight);
        ctx.restore();
        continue;
      }

      // Stacked bar: draw from bottom to top
      // Order: maintenance (bottom) -> down -> degraded -> up (top)
      let currentY = yOffset + scaledBarHeight;
      const minHeightPercent = 0.05; // 5% minimum height for visibility

      // Helper to calculate segment height with minimum 5% visibility
      const getSegmentHeight = (count: number): number => {
        if (count === 0) return 0;
        return Math.max(minHeightPercent * scaledBarHeight, Math.round((count / total) * scaledBarHeight));
      };

      // Calculate heights in reverse priority order (UP gets remaining)
      const maintenanceHeight = getSegmentHeight(barItem.countOfMaintenance);
      const downHeight = getSegmentHeight(barItem.countOfDown);
      const degradedHeight = getSegmentHeight(barItem.countOfDegraded);

      // Up fills the remaining space (back-calculated)
      const usedHeight = maintenanceHeight + downHeight + degradedHeight;
      const upHeight = barItem.countOfUp > 0 ? Math.max(0, scaledBarHeight - usedHeight) : 0;

      // Draw maintenance (blue) at bottom
      if (maintenanceHeight > 0) {
        currentY -= maintenanceHeight;
        ctx.fillStyle = colorMaintenance;
        ctx.fillRect(x, currentY, roundedBarWidth, maintenanceHeight);
      }

      // Draw down (red)
      if (downHeight > 0) {
        currentY -= downHeight;
        ctx.fillStyle = colorDown;
        ctx.fillRect(x, currentY, roundedBarWidth, downHeight);
      }

      // Draw degraded (yellow)
      if (degradedHeight > 0) {
        currentY -= degradedHeight;
        ctx.fillStyle = colorDegraded;
        ctx.fillRect(x, currentY, roundedBarWidth, degradedHeight);
      }

      // Draw up (green) at top - fill remaining height
      if (upHeight > 0) {
        ctx.fillStyle = colorUp;
        ctx.fillRect(x, yOffset, roundedBarWidth, upHeight);
      }

      ctx.restore();
    }

    // Reset global alpha
    ctx.globalAlpha = 1;
  }

  function handleMouseMove(event: MouseEvent) {
    if (!canvas || !data || data.length === 0 || canvasWidth === 0) return;

    const rect = canvas.getBoundingClientRect();
    const mouseX = event.clientX - rect.left;

    // Find which bar the mouse is over (a gap belongs to the bar on its left)
    const foundIndex = GetStatusBarIndexAt(mouseX, data.length, geometry);

    if (foundIndex >= 0) {
      const barX = GetStatusBarStart(foundIndex, geometry) + Math.round(geometry.barWidth) / 2;
      hoveredBar = { index: foundIndex, x: barX, data: data[foundIndex] };
      // Only redraw if hovered index changed
      if (hoveredIndex !== foundIndex) {
        hoveredIndex = foundIndex;
        drawBars(foundIndex);
      }
    } else {
      hoveredBar = null;
      if (hoveredIndex !== null) {
        hoveredIndex = null;
        drawBars(null);
      }
    }
  }

  function handleMouseLeave() {
    hoveredBar = null;
    if (hoveredIndex !== null) {
      hoveredIndex = null;
      drawBars(null);
    }
  }

  function handleBarClick(event: MouseEvent) {
    if (disableClick || !hoveredBar || !data) return;

    const barData = data[hoveredBar.index];
    const status = CollapseStatusCounts(barData);

    trackEvent("status_calendar_day_opened", {
      monitorTag,
      status,
      timestamp: barData.ts
    });
    const end = data[hoveredBar.index + 1]?.ts ?? getEndOfDayAtTz($selectedTimezone, barData.ts);
    selectedDay = { timestamp: barData.ts, end, status };
    dialogOpen = true;
  }

  function handleDialogClose() {
    selectedDay = null;
  }

  function getStatusColor(item: TimestampStatusCount): string {
    // A one-color day needs tooltip text in the same color
    if (dayStyle === "FULL") return GetStatusColor(item);

    const total = item.countOfUp + item.countOfDown + item.countOfDegraded + item.countOfMaintenance;
    if (total === 0) return "text-muted-foreground";

    if (item.countOfMaintenance > 0) return "text-maintenance";
    if (item.countOfDown > 0) return "text-down";
    if (item.countOfDegraded > 0) return "text-degraded";
    return "text-up";
  }

  onMount(() => {
    mounted = true;
    dpr = window.devicePixelRatio || 1;

    return () => {
      resizeObserver?.disconnect();
    };
  });

  // Set up resize observer when container becomes available
  $effect(() => {
    if (container && !resizeObserver) {
      canvasWidth = container.clientWidth;

      resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          canvasWidth = entry.contentRect.width;
        }
      });

      resizeObserver.observe(container);
    }
  });

  // Redraw when data, width, or theme changes
  $effect(() => {
    const _width = canvasWidth;
    const _data = data;
    const _mode = mode.current;
    const _geometry = geometry;

    if (_width > 0 && _data && _data.length > 0 && mounted) {
      drawBars(hoveredIndex);
    }
  });
</script>

<div class="relative w-full {className}" bind:this={container}>
  <!-- Separated bars round their own corners, so the wrapper must not cut them off -->
  <div class="overflow-hidden" style="border-radius: {barLayout === 'SEPARATED' ? 0 : radius}px;">
    <canvas
      bind:this={canvas}
      style="width: 100%; height: {barHeight + 8}px;"
      class="cursor-pointer"
      onmousemove={handleMouseMove}
      onmouseleave={handleMouseLeave}
      onclick={handleBarClick}
      aria-label="Status calendar showing {data.length}-day uptime data"
    ></canvas>
  </div>

  {#if hoveredBar}
    <div
      bind:this={tooltipEl}
      class="bg-popover text-popver-foreground pointer-events-none absolute z-20 w-max -translate-x-1/2 rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap"
      style={tooltipStyle}
    >
      <span class={getStatusColor(hoveredBar.data)}>{$t(GetStatusSummary(hoveredBar.data))}</span>
      <span class="text-muted-foreground">@</span>
      <!-- Manage pages have no dateAndTimeFormat, so the preview there falls back to the locale's date format -->
      {$formatDate(hoveredBar.data.ts, page.data.dateAndTimeFormat?.dateOnly ?? "PP")}
      {#if hoveredBar.data.latencyCount > 0 && IsReading(hoveredBar.data.avgLatency, display)}
        <span class="text-muted-foreground ml-1">|</span>
        <span class="ml-1">{FormatMonitorValue(hoveredBar.data.avgLatency, display)}</span>
      {/if}
    </div>
  {/if}
</div>

<!-- Day Detail Dialog -->
<MonitorDayDetail bind:open={dialogOpen} {monitorTag} {selectedDay} {display} />

<style>
  canvas {
    image-rendering: -webkit-optimize-contrast;
    image-rendering: crisp-edges;
    image-rendering: pixelated;
  }
</style>
