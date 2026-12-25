<script lang="ts">
  import type { DocsLayoutData } from "$lib/types/docs";
  import DocsSidebar from "../DocsSidebar.svelte";
  import DocsNavbar from "../DocsNavbar.svelte";
  import type { Snippet } from "svelte";
  import { resolve } from "$app/paths";
  import clientResolver from "$lib/client/resolver.js";

  interface Props {
    data: DocsLayoutData;
    children: Snippet;
  }

  let { data, children }: Props = $props();

  let isMobileMenuOpen = $state(false);

  function toggleMobileMenu() {
    isMobileMenuOpen = !isMobileMenuOpen;
  }

  function closeMobileMenu() {
    isMobileMenuOpen = false;
  }
</script>

<svelte:head>
  <!-- favicon -->
  <link rel="icon" href={data.config.favicon ? clientResolver(resolve, data.config.favicon) : data.config.favicon} />
</svelte:head>

<div class="bg-background text-foreground min-h-screen">
  <DocsNavbar config={data.config} onMenuToggle={toggleMobileMenu} {isMobileMenuOpen} />

  <div
    class="mx-auto w-[min(100%-2*var(--docs-margin),1360px)] lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-12"
  >
    <!-- Mobile sidebar overlay -->
    {#if isMobileMenuOpen}
      <div class="fixed inset-0 top-18 z-35 bg-black/50 lg:hidden" onclick={closeMobileMenu} role="presentation"></div>
    {/if}

    <!-- Sidebar: a drawer on small screens, a sticky column on large ones -->
    <aside
      class="bg-background scrollbar-hidden fixed top-18 bottom-0 left-0 z-40 w-[280px] overflow-y-auto px-4 transition-[translate,visibility] duration-300 ease-in-out lg:visible lg:sticky lg:z-auto lg:h-[calc(100vh-72px)] lg:w-auto lg:translate-x-0 lg:px-0 {isMobileMenuOpen
        ? 'translate-x-0'
        : 'invisible -translate-x-full'}"
    >
      <DocsSidebar config={data.config} currentSlug={data.currentSlug} onNavigate={closeMobileMenu} />
    </aside>

    <!-- Main content -->
    <div class="min-w-0 py-8 lg:pt-10">
      {@render children()}
    </div>
  </div>
</div>
