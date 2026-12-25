import { base } from "$app/paths";
import type { DocsConfig, DocsNavTab } from "$lib/types/docs";

/** Adds the base path, and the active docs version when the path does not name one. */
export function docsHref(config: DocsConfig, path: string): string {
  if (!path.startsWith("/")) return path;
  if (!path.startsWith("/docs") || !config.activeVersion || path.startsWith("/docs/spec/")) {
    return `${base}${path}`;
  }

  const suffix = path.replace(/^\/docs\/?/, "");
  if (suffix === config.activeVersion || suffix.startsWith(`${config.activeVersion}/`)) {
    return `${base}/docs/${suffix}`;
  }

  return `${base}/docs/${config.activeVersion}${suffix ? `/${suffix}` : ""}`;
}

export function docsTabHref(config: DocsConfig, tab: DocsNavTab): string {
  return docsHref(config, tab.url ?? `/docs/${tab.firstPageSlug ?? ""}`);
}
