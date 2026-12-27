import { afterEach, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { toast } from "svelte-sonner";
import Page from "./+page.svelte";
import { permissions } from "$lib/allPerms.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows why the server rejected a save", async () => {
  const error = "Send these values again: client_secret.";
  const replies: Record<string, [number, unknown]> = {
    getOidcSettingsMasked: [200, { issuer_url: "https://idp.example.com", client_secret: "****cret" }],
    storeSiteData: [400, { error }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const [status, body] = replies[JSON.parse(String(init.body)).action] ?? [200, []];
      return new Response(JSON.stringify(body), { status });
    }),
  );
  const shown = vi.spyOn(toast, "error");
  const screen = await render(Page, { data: { userPermissions: permissions.map((p) => p.id) } } as never);

  await screen.getByRole("button", { name: "Save Settings" }).click();

  await vi.waitFor(() => expect(shown).toHaveBeenCalledWith(error));
});
