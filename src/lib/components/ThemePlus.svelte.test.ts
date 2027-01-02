import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render } from "vitest-browser-svelte";
import ThemePlus from "./ThemePlus.svelte";

const location = $state({ url: new URL("http://localhost/monitors/group?theme=dark") });
vi.mock("$app/state", () => ({
  page: {
    data: { globalPageVisibilitySettings: {} },
    params: {},
    route: { id: null },
    get url() {
      return location.url;
    },
  },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("copies the link of the page that the visitor is on", async () => {
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const screen = await render(ThemePlus, { hideNotificationsPopover: true });

  location.url = new URL("http://localhost/monitors/member?theme=light");
  await vi.waitFor(() => expect(screen.container.querySelector(".lucide-share-2")).not.toBeNull());
  screen.container.querySelector<HTMLElement>(".lucide-share-2")!.closest("button")!.click();

  await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("http://localhost/monitors/member?theme=light"));
});
