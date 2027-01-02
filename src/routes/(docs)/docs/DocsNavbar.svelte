<script lang="ts">
  import type { DocsConfig } from "$lib/types/docs";

  import { goto } from "$app/navigation";
  import { base } from "$app/paths";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import Github from "@lucide/svelte/icons/github";
  import Menu from "@lucide/svelte/icons/menu";
  import Moon from "@lucide/svelte/icons/moon";
  import Search from "@lucide/svelte/icons/search";
  import Sun from "@lucide/svelte/icons/sun";
  import X from "@lucide/svelte/icons/x";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu/index.js";
  import { toggleMode, mode } from "mode-watcher";
  import DocsSearch from "./DocsSearch.svelte";
  import { docsHref, docsTabHref } from "./docs-links";

  interface Props {
    config: DocsConfig;
    /** Set on pages with a sidebar. The landing page has none, so it shows no menu button and no active tab. */
    onMenuToggle?: () => void;
    isMobileMenuOpen?: boolean;
    searchOpen?: boolean;
  }

  let { config, onMenuToggle, isMobileMenuOpen = false, searchOpen = $bindable(false) }: Props = $props();

  const tabs = $derived(config.navigation?.tabs ?? []);
  const versions = $derived(config.versions ?? []);
  const activeVersion = $derived(versions.find((version) => version.slug === config.activeVersion) ?? versions[0]);
  const activeTabKey = $derived(
    onMenuToggle ? (config.activeTabKey ?? tabs.find((tab) => tab.sidebar?.length)?.key ?? tabs[0]?.key) : null
  );

  function selectVersion(slug: string) {
    const firstPage = versions.find((version) => version.slug === slug)?.firstPageSlug;
    goto(docsHref({ ...config, activeVersion: slug }, `/docs/${firstPage ?? ""}`));
  }
</script>

<header>
  <div class="row">
    <nav class="main" aria-label="Main">
      {#if onMenuToggle}
        <button
          type="button"
          class="menu"
          onclick={onMenuToggle}
          aria-label="Toggle menu"
          aria-expanded={isMobileMenuOpen}
        >
          {#if isMobileMenuOpen}<X size={18} />{:else}<Menu size={18} />{/if}
        </button>
      {/if}
      <a href="{base}/docs" class="brand">
        <img src="{base}/logo96.png" alt="" width="24" height="24" />
        {config.name}
      </a>
      {#if activeVersion}
        <DropdownMenu.Root>
          <DropdownMenu.Trigger class="version" aria-label="Docs version: {activeVersion.name}">
            {activeVersion.name}<ChevronDown size={14} />
          </DropdownMenu.Trigger>
          <DropdownMenu.Content class="w-56" align="start">
            <DropdownMenu.Label>Select Version</DropdownMenu.Label>
            <DropdownMenu.Group>
              {#each versions as version (version.slug)}
                <DropdownMenu.Item onclick={() => selectVersion(version.slug)}>{version.name}</DropdownMenu.Item>
              {/each}
            </DropdownMenu.Group>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      {/if}
      <div class="tabs">
        {#each tabs as tab (tab.name)}
          <a
            href={docsTabHref(config, tab)}
            rel={tab.url ? "external" : undefined}
            aria-current={tab.key && tab.key === activeTabKey ? "true" : undefined}>{tab.name}</a
          >
        {/each}
      </div>
      <button type="button" class="search" onclick={() => (searchOpen = true)} aria-label="Search the docs">
        <Search size={16} />
        <span>Search</span>
        <kbd>⌘K</kbd>
      </button>
    </nav>
    <a href="https://github.com/rajnandan1/kener" target="_blank" rel="noopener noreferrer" class="box github">
      <Github size={16} />GitHub
    </a>
    <button type="button" class="box theme" onclick={toggleMode} aria-label="Toggle theme">
      {#if mode.current === "dark"}<Sun size={16} />{:else}<Moon size={16} />{/if}
    </button>
  </div>
</header>

<DocsSearch bind:open={searchOpen} />

<style>
  /* Separate boxes in one row. 72px high in total: the docs layout and the table of contents offset by it. */
  header {
    position: sticky;
    top: 0;
    z-index: 50;
    padding: 12px 0;
    background: var(--background);
  }

  .row {
    display: flex;
    gap: 4px;
    width: min(100% - 2 * var(--docs-margin), 1360px);
    margin-inline: auto;
    font-size: 0.875rem;
    font-weight: 500;
  }

  .main,
  .box {
    display: flex;
    align-items: center;
    height: 48px;
    border-radius: 8px;
    background: var(--foreground);
    color: var(--background);
  }

  .main {
    flex: 1;
    min-width: 0;
    gap: 0.75rem;
    padding: 0 6px 0 14px;
  }

  .box {
    justify-content: center;
    gap: 0.5rem;
    padding: 0 1rem;
    cursor: pointer;
  }

  .theme {
    width: 48px;
    padding: 0;
  }

  .menu {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    margin-left: -8px;
    cursor: pointer;
  }

  header :is(a, button),
  header :global(.version) {
    transition: opacity 0.2s;
  }

  header :is(a, button):hover,
  header :global(.version:hover) {
    opacity: 0.78;
  }

  header :is(a, button):focus-visible,
  header :global(.version:focus-visible) {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }

  .brand {
    display: inline-flex;
    align-items: center;
    gap: 0.625rem;
    font-size: 1rem;
    font-weight: 600;
    letter-spacing: -0.02em;
    white-space: nowrap;
  }

  header :global(.version) {
    display: inline-flex;
    align-items: center;
    gap: 0.125rem;
    height: 36px;
    color: color-mix(in oklch, var(--background) 72%, transparent);
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .tabs {
    display: none;
    gap: 4px;
    margin-left: auto;
  }

  .tabs a {
    padding: 0.4375rem 0.625rem;
    border-radius: 6px;
    white-space: nowrap;
  }

  .tabs a[aria-current] {
    background: #ff6600;
    color: oklch(0.141 0.005 285.823);
  }

  .search {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    height: 36px;
    margin-left: auto;
    padding: 0 0.625rem;
    border-radius: 6px;
    background: color-mix(in oklch, var(--background) 16%, transparent);
    cursor: pointer;
  }

  .search kbd {
    font-family: "Geist Mono", ui-monospace, monospace;
    font-size: 0.75rem;
    opacity: 0.75;
  }

  .search :is(span, kbd),
  .github {
    display: none;
  }

  @media (min-width: 600px) {
    .search span,
    .github {
      display: flex;
    }
  }

  @media (min-width: 1024px) {
    .tabs {
      display: flex;
    }

    .menu {
      display: none;
    }

    .search {
      margin-left: 0;
    }
  }

  @media (min-width: 1240px) {
    .search kbd {
      display: flex;
    }
  }
</style>
