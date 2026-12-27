import { base } from "$app/paths";
import type { LayoutServerLoad } from "./$types";
import { adminLocaleTag, resolveAdminLocale, translateAdmin } from "$lib/admin-i18n/messages";

// The root error component is preloaded even on public pages. Resolve its small
// vocabulary here so loading it never pulls panel catalogues into the browser.
const boundaryMessages = [
  "Status page temporarily unavailable",
  "Something went wrong",
  "This status page is temporarily unavailable",
  "We are having trouble serving this page right now. It usually resolves on its own.",
  "This page will retry automatically in 30 seconds.",
  "The page you requested could not be loaded.",
  "Forbidden",
  "Internal Error",
  "Not Found",
  "Unauthorized",
];

/** Keep the administrative error boundary localizable even if a group layout fails. */
export const load: LayoutServerLoad = ({ cookies, request, route, url }) => {
  // A public status page can also have the slug "account" or "manage".
  const isAdminRoute =
    route.id === null
      ? url.pathname.startsWith(base) && /^\/(manage|account)(\/|$)/.test(url.pathname.slice(base.length))
      : route.id.startsWith("/(manage)/") || route.id.startsWith("/(account)/");
  if (!isAdminRoute) return { adminLocale: null, adminErrors: null };
  const adminLocale = resolveAdminLocale(cookies.get("kener_admin_locale"), request.headers.get("accept-language"));
  return {
    adminLocale,
    adminErrors: {
      lang: adminLocaleTag(adminLocale),
      text: Object.fromEntries(boundaryMessages.map((message) => [message, translateAdmin(adminLocale, message)])),
    },
  };
};
