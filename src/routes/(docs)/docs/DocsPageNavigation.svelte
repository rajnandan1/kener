<script lang="ts">
  import type { DocsPage } from "$lib/types/docs";
  import { base } from "$app/paths";
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  interface Props {
    prevPage: DocsPage | null;
    nextPage: DocsPage | null;
  }

  let { prevPage, nextPage }: Props = $props();

  function getHref(slug: string): string {
    return `${base}/docs/${slug}`;
  }
</script>

<nav class="mt-16" aria-label="Previous and next page">
  <div class="grid gap-1.5 sm:grid-cols-2">
    {#if prevPage}
      <a
        href={getHref(prevPage.slug)}
        class=" text-foreground border-border hover:bg-muted flex items-center justify-start gap-3 rounded-xl border p-5 no-underline transition-all duration-200"
      >
        <ChevronLeft class="h-4 w-4" />
        <div class="flex flex-col gap-1">
          <span class="text-muted-foreground text-sm">Previous</span>
          <span class="text-base font-medium">{prevPage.title}</span>
        </div>
      </a>
    {:else}
      <div></div>
    {/if}

    {#if nextPage}
      <a
        href={getHref(nextPage.slug)}
        class="text-foreground border-border hover:bg-muted flex items-center justify-end gap-3 rounded-xl border p-5 text-right no-underline transition-all duration-200"
      >
        <div class="flex flex-col gap-1">
          <span class="text-muted-foreground text-sm">Next</span>
          <span class="text-base font-medium">{nextPage.title}</span>
        </div>
        <ChevronRight class="h-4 w-4" />
      </a>
    {:else}
      <div></div>
    {/if}
  </div>
</nav>
