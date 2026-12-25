<script module lang="ts">
  export interface DemoMonitor {
    name: string;
    href: string;
    /** What the check reports while it passes. */
    ok: string;
    /** What the check reports while it fails. */
    fail: string;
  }

  /** One step after the first check: a real Kener screen from static/docs-demo and the words next to it. */
  export interface DemoScreen {
    label: string;
    image: string;
    alt: string;
    title: string;
    text: string;
    link: string;
    href: string;
    tone: "down" | "up";
  }
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { base } from "$app/paths";
  import Pause from "@lucide/svelte/icons/pause";
  import Play from "@lucide/svelte/icons/play";

  type Status = "up" | "degraded" | "down";

  interface Props {
    monitors: DemoMonitor[];
    screens: DemoScreen[];
  }

  let { monitors, screens }: Props = $props();

  const COLUMNS = 60;
  /** The API monitor fails, because the screens show an API outage. */
  const FAILING = 0;
  /** The alert in the screens waits for three failed checks. */
  const FAILURES_BEFORE_ALERT = 3;
  const SECONDS_PER_SCREEN = 6;

  // Fixed past outages [monitor, column], so the server and the browser render the same wall.
  const PAST: [number, number][] = [
    [3, 8],
    [0, 21],
    [7, 30],
    [10, 41],
    [5, 47]
  ];

  function seed(row: number): Status[] {
    const checks: Status[] = Array.from({ length: COLUMNS }, () => "up");
    for (const [pastRow, column] of PAST) {
      if (pastRow === row) checks.splice(column, 5, "degraded", "degraded", "down", "down", "down");
    }
    return checks;
  }

  let history = $derived(monitors.map((_, row) => seed(row)));
  /** 0 is the monitor wall, 1 and up index screens. */
  let stage = $state(0);
  let ticking = $state(false);
  let outage = $state(false);
  let failures = $state(0);
  let secondsOnScreen = 0;

  const tone = $derived(stage > 0 ? screens[stage - 1].tone : failures > 0 ? "down" : "idle");
  const title = $derived(
    stage > 0
      ? screens[stage - 1].title
      : failures > 0
        ? `${monitors[FAILING].name} is down`
        : "All systems operational"
  );

  function show(next: number) {
    stage = next;
    secondsOnScreen = 0;
  }

  function tick() {
    if (stage === 0) {
      if (outage && failures === FAILURES_BEFORE_ALERT) return show(1);
      history = history.map((row, i) => [...row.slice(1), outage && i === FAILING ? "down" : "up"]);
      if (outage) failures += 1;
    } else if (outage && ++secondsOnScreen >= SECONDS_PER_SCREEN) {
      if (stage < screens.length) show(stage + 1);
      else outage = false;
    }
  }

  function reset() {
    history = monitors.map((_, row) => seed(row));
    failures = 0;
    outage = false;
    show(0);
  }

  function takeOneDown() {
    reset();
    outage = true;
    ticking = true;
    tick();
  }

  /** A reader who picks a stage keeps it: the story stops moving on by itself. */
  function pick(next: number) {
    if (next === 0) return reset();
    outage = false;
    show(next);
  }

  let frame: HTMLElement;

  onMount(() => {
    ticking = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let visible = false;
    const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    observer.observe(frame);
    const timer = setInterval(() => {
      if (ticking && visible && !document.hidden) tick();
    }, 1000);

    return () => {
      clearInterval(timer);
      observer.disconnect();
    };
  });
</script>

<div class="demo" bind:this={frame}>
  <div class="head" data-tone={tone}>
    <p aria-live="polite">{title}</p>
    <div class="controls">
      <button type="button" onclick={takeOneDown}>{stage > 0 || failures > 0 ? "Start again" : "Take one down"}</button>
      <button
        type="button"
        class="icon"
        onclick={() => (ticking = !ticking)}
        aria-label={ticking ? "Pause the demo" : "Run the demo"}
      >
        {#if ticking}<Pause size={15} />{:else}<Play size={15} />{/if}
      </button>
    </div>
  </div>

  <div class="stages" role="group" aria-label="Stages of the outage">
    {#each ["Check", ...screens.map((screen) => screen.label)] as label, i (label)}
      <button type="button" aria-pressed={stage === i} onclick={() => pick(i)}>{label}</button>
    {/each}
  </div>

  <div class="body">
    <ul class="wall" class:shown={stage === 0}>
      {#each monitors as monitor, row (monitor.name)}
        {@const status = history[row][COLUMNS - 1]}
        <li>
          <a href={monitor.href}>
            <span class="name">{monitor.name}</span>
            <span class="bar" aria-hidden="true">
              {#each history[row] as check, column (column)}
                <i data-status={check}></i>
              {/each}
            </span>
            <span class="reading" data-status={status}>{status === "up" ? monitor.ok : monitor.fail}</span>
          </a>
        </li>
      {/each}
    </ul>

    {#each screens as screen, i (screen.label)}
      <div class="screen" class:shown={stage === i + 1}>
        <div class="words">
          <p>{screen.text}</p>
          <a href={screen.href}>{screen.link}</a>
        </div>
        {#each ["light", "dark"] as theme (theme)}
          <picture class={theme === "light" ? "dark:hidden" : "hidden dark:block"}>
            <source media="(max-width: 599px)" srcset="{base}/docs-demo/{screen.image}-sm-{theme}.webp" />
            <img
              src="{base}/docs-demo/{screen.image}-{theme}.webp"
              alt={screen.alt}
              width="2000"
              height="1000"
              loading="lazy"
            />
          </picture>
        {/each}
      </div>
    {/each}
  </div>
</div>

<style>
  .demo {
    border: 1px solid var(--line);
    border-radius: var(--r-surface);
    overflow: hidden;
    background: var(--card);
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 0.875rem 0.875rem 1.25rem;
    transition: background 0.3s;
  }

  .head p {
    font-size: 1.125rem;
    font-weight: 500;
    letter-spacing: -0.015em;
    line-height: 1.3;
  }

  .head[data-tone="down"] {
    background: var(--down);
    color: #fff;
  }

  .head[data-tone="up"] {
    background: var(--up);
    color: var(--ink);
  }

  .controls {
    display: flex;
    gap: 0.375rem;
  }

  .controls button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 2.25rem;
    padding: 0 0.875rem;
    border: 1px solid color-mix(in oklch, currentColor 24%, transparent);
    border-radius: var(--r-control);
    font-size: 0.875rem;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.2s;
  }

  .controls button:hover {
    background: color-mix(in oklch, currentColor 9%, transparent);
  }

  .controls button:focus-visible {
    outline-color: currentColor;
  }

  .controls .icon {
    width: 2.25rem;
    padding: 0;
  }

  .stages {
    display: flex;
    border-top: 1px solid var(--line);
  }

  .stages button {
    flex: 1 1 auto;
    padding: 0.625rem 0.25rem;
    color: var(--muted-foreground);
    font-size: 0.9375rem;
    font-weight: 500;
    cursor: pointer;
    transition:
      background 0.2s,
      color 0.2s;
  }

  .stages button + button {
    border-left: 1px solid var(--line);
  }

  .stages button:hover {
    color: var(--foreground);
  }

  .stages button[aria-pressed="true"] {
    background: var(--foreground);
    color: var(--background);
  }

  .stages button:focus-visible,
  .wall a:focus-visible {
    outline-offset: -2px;
  }

  /* All stages share one cell, so the frame keeps its height when the stage changes. */
  .body {
    display: grid;
    border-top: 1px solid var(--line);
  }

  .wall,
  .screen {
    grid-area: 1 / 1;
    min-width: 0;
    visibility: hidden;
    opacity: 0;
  }

  .shown {
    visibility: visible;
    opacity: 1;
    transition: opacity 0.3s;
  }

  .wall {
    display: flex;
    flex-direction: column;
  }

  .wall li {
    flex: 1;
    display: grid;
  }

  .wall li + li {
    border-top: 1px solid var(--line);
  }

  .wall a {
    display: grid;
    grid-template-columns: 7.5rem minmax(0, 1fr) 11.5rem;
    align-items: center;
    gap: 1.25rem;
    padding: 0.375rem 1.25rem;
    transition: background 0.2s;
  }

  .wall a:hover {
    background: color-mix(in oklch, var(--foreground) 5%, transparent);
  }

  .name {
    font-size: 0.9375rem;
    font-weight: 500;
  }

  .bar {
    display: flex;
    gap: 3px;
    height: 1.5rem;
  }

  i {
    flex: 1 1 0;
    min-width: 0;
    border-radius: 2px;
    background: var(--up);
  }

  i[data-status="degraded"] {
    background: var(--degraded);
  }

  i[data-status="down"] {
    background: var(--down);
  }

  .reading {
    font-family: "Geist Mono", ui-monospace, monospace;
    font-size: 0.8125rem;
    color: var(--muted-foreground);
    text-align: right;
    white-space: nowrap;
  }

  .reading[data-status="down"] {
    color: var(--foreground);
    font-weight: 500;
  }

  .screen {
    display: flex;
    flex-direction: column;
  }

  .words {
    padding: 1.25rem;
  }

  .words p {
    max-width: 36ch;
    font-size: 1.125rem;
    line-height: 1.5;
    text-wrap: pretty;
  }

  .words a {
    display: inline-block;
    margin-top: 1rem;
    font-weight: 500;
    text-decoration: underline;
    text-decoration-color: color-mix(in oklch, currentColor 35%, transparent);
    text-underline-offset: 4px;
  }

  .words a:hover {
    text-decoration-color: currentColor;
  }

  picture {
    flex: 1;
    min-width: 0;
    border-top: 1px solid var(--line);
    background: var(--background);
  }

  img {
    width: 100%;
    height: auto;
  }

  @media (min-width: 905px) {
    .screen {
      display: grid;
      grid-template-columns: minmax(16rem, 27rem) minmax(0, 928px);
    }

    .words {
      padding: 1.75rem 2rem 1.75rem 1.25rem;
    }

    picture {
      border-top: 0;
      border-left: 1px solid var(--line);
    }
  }

  @media (max-width: 904px) {
    .wall a {
      grid-template-columns: 1fr auto;
      gap: 0.25rem 1rem;
      padding: 0.5rem 1rem 0.625rem;
    }

    .bar {
      grid-column: 1 / -1;
      grid-row: 2;
      height: 1rem;
    }

    .head {
      padding-left: 1rem;
    }
  }

  @media (max-width: 599px) {
    .stages button {
      font-size: 0.8125rem;
    }

    /* The newest 40 checks keep each tick wide enough to read. */
    i:nth-child(-n + 20) {
      display: none;
    }
  }
</style>
