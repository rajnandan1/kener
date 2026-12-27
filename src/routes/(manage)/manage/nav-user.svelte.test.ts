import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import NavUser from "./nav-user.svelte";

const page = vi.hoisted(() => ({ data: { userDb: {} as Record<string, unknown> } }));
vi.mock("$app/state", () => ({ page }));

async function openAccount(auth_provider: "local" | "oidc") {
  page.data.userDb = { name: "Test User", email: "user@example.com", role_ids: ["member"], auth_provider };
  const context = new Map<unknown, unknown>([[Symbol.for("scn-sidebar"), { isMobile: false, state: "expanded" }]]);
  const screen = await render(NavUser, { context });
  await screen.getByRole("button", { name: /user@example.com/ }).click();
  await screen.getByRole("menuitem", { name: "Account" }).click();
  await expect.element(screen.getByLabelText("Name")).toBeInTheDocument();
  return screen;
}

describe("the account dialog", () => {
  it("shows the password form to a user who signs in with a password", async () => {
    const screen = await openAccount("local");
    await expect.element(screen.getByLabelText("Change Password")).toBeInTheDocument();
  });

  it("shows no password form to an SSO user", async () => {
    const screen = await openAccount("oidc");
    expect(screen.getByLabelText("Change Password").query()).toBeNull();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });
});
