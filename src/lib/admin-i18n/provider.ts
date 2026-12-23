import { setContext } from "svelte";
import { derived, writable, type Writable } from "svelte/store";
import { base } from "$app/paths";
import { getAdminLanguage, isAdminLocale, type AdminLocale } from "./languages";
import { translateAdmin } from "./messages";
import { contextKey, type AdminI18nContext, type AdminTranslator } from "./context";

const editorPhraseKeys = [
  "Find",
  "Search",
  "Replace",
  "next",
  "previous",
  "all",
  "match case",
  "regexp",
  "by word",
  "replace",
  "replace all",
  "close",
  "Go to line",
  "go",
  "current match",
  "on line",
  "replaced match on line $",
  "replaced $ matches",
  "Selection deleted",
  "Diagnostics",
  "No diagnostics",
  "Completions",
  "Control character",
  "Fold line",
  "Unfold line",
  "to",
  "folded code",
  "unfold",
  "Folded lines",
  "Unfolded lines",
];
function phrases(translate: AdminTranslator): Record<string, string> {
  return Object.fromEntries(editorPhraseKeys.map((key) => [key, translate(key)]));
}

/** Each layout owns its state, including during concurrent server rendering. */
export function createAdminI18n(initialLocale: AdminLocale): AdminI18nContext {
  const locale: Writable<AdminLocale> = writable(initialLocale);
  const t = derived(
    locale,
    ($locale): AdminTranslator =>
      (message, values) =>
        translateAdmin($locale, message, values),
  );
  const result: AdminI18nContext = {
    active: true,
    locale,
    t,
    dateLocale: derived(locale, ($locale) => getAdminLanguage($locale).dateLocale),
    editorPhrases: derived(t, ($t) => phrases($t)),
    setLocale(value) {
      if (!isAdminLocale(value)) return;
      locale.set(value);
      if (typeof document !== "undefined") {
        const secure = window.location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `kener_admin_locale=${value}; Path=${base || "/"}; Max-Age=31536000; SameSite=Lax${secure}`;
      }
    },
  };
  setContext(contextKey, result);
  return result;
}
