<script lang="ts">
  import { onDestroy } from "svelte";
  import { i18n, documentDirection, getLocaleDirection, LOCALE_STORAGE_KEY, RTL_LOCALES } from "$lib/stores/i18n";

  interface Props {
    defaultLocale: string;
    localeCodes: string[];
  }

  let { defaultLocale, localeCodes }: Props = $props();

  // Runs in <head> before the body paints, so a right-to-left page does not flash left-to-right.
  // It picks the locale the same way the i18n store does: saved choice first, then the default.
  const firstPaintScript = $derived(
    `<script>(function(){try{var c=${JSON.stringify(localeCodes)},l=${JSON.stringify(defaultLocale)},r=${JSON.stringify(RTL_LOCALES)};` +
      `var s=localStorage.getItem(${JSON.stringify(LOCALE_STORAGE_KEY)});if(s&&c.indexOf(s)>-1)l=s;` +
      `var e=document.documentElement;e.lang=l;e.dir=r.indexOf(l.split("-")[0])>-1?"rtl":"ltr";}catch(_){}})();<\/script>`
  );

  // Keep <html lang> and <html dir> in step when the visitor switches language.
  $effect(() => {
    const locale = $i18n.currentLocale;
    const dir = getLocaleDirection(locale);
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    documentDirection.set(dir);
  });

  // The admin pages are English and left to right; restore that when leaving the public pages.
  onDestroy(() => {
    documentDirection.set("ltr");
    if (typeof document === "undefined") return;
    document.documentElement.lang = "en";
    document.documentElement.dir = "ltr";
  });
</script>

<svelte:head>
  {@html firstPaintScript}
</svelte:head>
