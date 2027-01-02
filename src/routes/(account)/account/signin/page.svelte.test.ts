import { expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import SignInPage from "./+page.svelte";

// The form action replaces the query string, so it is the only thing that carries "next" to the login action.
it("posts the return path with the login form", async () => {
  const data = { isAdminAccountCreated: true, isSetupComplete: true, returnPath: "/team" };

  const screen = await render(SignInPage, { data, form: null } as never);

  expect(screen.container.querySelector("form")?.getAttribute("action")).toBe("?/login&next=%2Fteam");
});
