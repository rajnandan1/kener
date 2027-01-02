import type { PageServerLoad } from "./$types";

const localeFiles = import.meta.glob("/src/lib/locales/*.json");

/** Counted from the locale files so the landing page never states an outdated number. */
export const load: PageServerLoad = async () => ({ languageCount: Object.keys(localeFiles).length });
