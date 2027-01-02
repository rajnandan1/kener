import { expect, it } from "vitest";
import {
  getAdjacentPages,
  getAllPages,
  getDocsConfig,
  getMarkdownContent,
  getVersionDocsLlmEntries,
} from "./docs-utils.server";

const tabs = getDocsConfig("v4").navigation?.tabs ?? [];
const slugs = new Set(tabs.flatMap((tab) => getAllPages(getDocsConfig("v4", tab.key))).map((page) => page.slug));

it("skips a sidebar group that has no page of its own", () => {
  expect(getAdjacentPages("v4/sharing").next?.slug).toBe("v4/alerting/overview");
  expect(getAdjacentPages("v4/alerting/overview").prev?.slug).toBe("v4/sharing");

  const urls = getVersionDocsLlmEntries("v4", "https://kener.ing").map((entry) => entry.url);
  expect(urls).toContain("https://kener.ing/docs/raw/v4/alerting/overview.md");
  expect(urls).not.toContain("https://kener.ing/docs/raw/v4/alerting.md");
});

it("has a page for each v4 docs link in the v4 pages", () => {
  const broken = [...slugs].flatMap((slug) =>
    [...(getMarkdownContent(slug) ?? "").matchAll(/\]\(\/docs\/(v4\/[^)#\s]+)/g)]
      .map(([, link]) => link.replace(/\/$/, ""))
      .filter((link) => !slugs.has(link))
      .map((link) => `${slug} -> ${link}`),
  );

  expect(slugs.size).toBeGreaterThan(0);
  expect(broken).toEqual([]);
});
