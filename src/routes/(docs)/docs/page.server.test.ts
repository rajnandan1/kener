import { readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { load } from "./+page.server";

it("counts every locale file for the docs landing page", async () => {
  const data = await load({} as Parameters<typeof load>[0]);

  expect(data).toEqual({ languageCount: readdirSync("src/lib/locales").filter((f) => f.endsWith(".json")).length });
});
