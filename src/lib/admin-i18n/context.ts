import { getContext } from "svelte";
import { readable, type Readable } from "svelte/store";
import type { Locale } from "date-fns";
import type { AdminLocale } from "./languages";
import { interpolate, type AdminMessageValues } from "./interpolate";

export type { AdminLocale } from "./languages";
export type AdminTranslator = (message: string, values?: AdminMessageValues) => string;
export interface AdminI18nContext {
  active: boolean;
  locale: Readable<AdminLocale>;
  t: Readable<AdminTranslator>;
  dateLocale: Readable<Locale | undefined>;
  editorPhrases: Readable<Record<string, string>>;
  setLocale: (locale: AdminLocale) => void;
}
export const contextKey = Symbol("kener-admin-i18n");

// Public components must not import the panel dictionaries, including through date formatting.
const fallback: AdminI18nContext = {
  active: false,
  locale: readable<AdminLocale>("en"),
  t: readable<AdminTranslator>((message, values) => (values ? interpolate(message, values) : message)),
  dateLocale: readable(undefined),
  editorPhrases: readable({}),
  setLocale: () => {},
};

/** Shared components retain their original English behavior outside admin/account layouts. */
export function getAdminI18n(): AdminI18nContext {
  return getContext<AdminI18nContext>(contextKey) ?? fallback;
}
