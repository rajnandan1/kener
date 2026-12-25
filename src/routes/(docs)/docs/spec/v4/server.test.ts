import { expect, it } from "vitest";
import { GET } from "./+server";

it("serves the share tags in the HTML, before any JavaScript runs", async () => {
  const response = await GET({} as Parameters<typeof GET>[0]);
  const html = await response.text();

  expect(response.headers.get("content-type")).toContain("text/html");
  expect(html).toContain('<meta property="og:title" content="Kener API Reference" />');
  expect(html).toContain('<meta property="og:image" content="https://kener.ing/og.jpg" />');
  expect(html.match(/<title>/g)).toHaveLength(1);
});
