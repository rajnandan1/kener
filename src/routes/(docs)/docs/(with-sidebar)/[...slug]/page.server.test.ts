import { expect, it, vi } from "vitest";
import type { DocsPageData } from "$lib/types/docs";

vi.mock("$app/paths", () => ({ base: "/status" }));

import { load } from "./+page.server";

const loadPage = (slug: string) => load({ params: { slug } } as Parameters<typeof load>[0]);

it("adds the base path to the links of a page, and leaves its code samples as they are", async () => {
  const { htmlContent } = (await loadPage("v4/guides/custom-js-css-guide")) as DocsPageData & { htmlContent: string };

  const paths = [...htmlContent.matchAll(/(?:href|src)="(\/[^"]*)"/g)].map(([, path]) => path);
  expect(paths).not.toHaveLength(0);
  expect(paths.filter((path) => !path.startsWith("/status/"))).toEqual([]);
  expect(htmlContent).toContain("&quot;/custom.js&quot;");
});

it("adds the base path to the redirect from a version to its first page", async () => {
  await expect(loadPage("v4")).rejects.toMatchObject({
    status: 302,
    location: expect.stringMatching(/^\/status\/docs\/v4\/./),
  });
});
