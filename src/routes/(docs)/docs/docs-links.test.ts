import { describe, expect, it } from "vitest";
import type { DocsConfig } from "$lib/types/docs";
import { docsHref, docsTabHref } from "./docs-links";

const config = { activeVersion: "v4" } as DocsConfig;

describe("docsHref", () => {
  it.each([
    ["/docs", "/docs/v4"],
    ["/docs/pages", "/docs/v4/pages"],
    ["/docs/v4", "/docs/v4"],
    ["/docs/v4/pages", "/docs/v4/pages"],
    ["/docs/spec/v4/", "/docs/spec/v4/"],
    ["https://example.com", "https://example.com"],
  ])("maps %s to %s", (path, href) => {
    expect(docsHref(config, path)).toBe(href);
  });
});

describe("docsTabHref", () => {
  it("uses the tab URL when it has one, and its first page otherwise", () => {
    expect(docsTabHref(config, { name: "API", url: "/docs/spec/v4/" })).toBe("/docs/spec/v4/");
    expect(docsTabHref(config, { name: "Guides", firstPageSlug: "v4/guides/base-path" })).toBe(
      "/docs/v4/guides/base-path",
    );
  });
});
