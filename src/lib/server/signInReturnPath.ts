import serverResolve from "./resolver.js";

const SITE = "http://site.invalid";

/**
 * Where a sign-in ends: the path in "next" when it is a page of this site, else the dashboard.
 * Anyone can write the URL, so "next" is hostile until it passes.
 */
export default function signInReturnPath(searchParams: URLSearchParams): string {
  const dashboard = serverResolve("/manage/app/site-configurations");
  const [next, ...more] = searchParams.getAll("next");

  // A browser reads "\" as "/" and drops tabs and newlines, so both can hide another host.
  if (
    !next ||
    more.length > 0 ||
    next.length > 2000 ||
    !next.startsWith("/") ||
    next.startsWith("//") ||
    /[\x00-\x20\x7f\\]/.test(next)
  ) {
    return dashboard;
  }

  try {
    // The parser removes "." and ".." segments, so the checks below see the path that the browser asks for.
    const url = new URL(next, SITE);
    // SvelteKit matches a route on the decoded path, so /account/%76erify is /account/verify.
    const path = decodeURI(url.pathname);
    const base = process.env.KENER_BASE_PATH || "";

    const isPageOfThisSite =
      url.origin === SITE &&
      !path.includes("//") &&
      !/[\x00-\x1f\x7f\\]/.test(path) &&
      (path === base || path.startsWith(`${base}/`)) &&
      // Some GET pages below /account/ change state: an invitation link signs the visitor out.
      // "/account" alone can be a status page.
      !path.startsWith(`${base}/account/`);

    return isPageOfThisSite ? url.pathname + url.search + url.hash : dashboard;
  } catch {
    return dashboard; // malformed percent-encoding
  }
}
