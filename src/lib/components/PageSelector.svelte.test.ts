import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-svelte";
import PageSelector from "./PageSelector.svelte";

const { navigated } = vi.hoisted(() => ({ navigated: [] as (() => void)[] }));
vi.mock("$app/navigation", () => ({ afterNavigate: (callback: () => void) => navigated.push(callback) }));
vi.mock("$app/state", () => ({ page: { params: { page_path: "pa" } } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("closes the menu after the visitor selects a page", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json([
      { page_path: "pa", page_title: "Page A" },
      { page_path: "pb", page_title: "Page B" },
    ]),
  );
  const screen = await render(PageSelector);
  await screen.getByRole("button", { name: "Page A" }).click();

  // The test has no router: stop the real navigation and report it as SvelteKit does
  const link = screen.getByRole("link", { name: "Page B" });
  await expect.element(link).toBeInTheDocument();
  link.element().addEventListener("click", (event) => event.preventDefault());
  await link.click();
  navigated.forEach((callback) => callback());

  await expect.element(link).not.toBeInTheDocument();
});
