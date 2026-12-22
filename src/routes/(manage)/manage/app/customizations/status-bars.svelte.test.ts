import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { toast } from "svelte-sonner";
import Customizations from "./+page.svelte";

vi.mock("svelte-sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Other cards of the page need these: the editor does not compile here, and tooltips need the app layout
vi.mock("svelte-codemirror-editor", () => ({ default: () => {} }));
vi.mock("$lib/components/ui/tooltip/index.js", () => ({ Root: () => {}, Trigger: () => {}, Content: () => {} }));

async function renderCard(stored: object, saveResult: object = { success: true }) {
  const saved: unknown[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (_url, init) => {
    const { action, data } = JSON.parse(String(init?.body ?? "{}"));
    if (action === "getAllSiteData") return Response.json(stored);
    if (action === "storeSiteData") {
      saved.push(data);
      return Response.json(saveResult);
    }
    return Response.json([]);
  });
  const screen = await render(Customizations);
  await expect.element(screen.getByRole("radio", { name: /Share of the day/ })).toBeInTheDocument();
  return { screen, saved };
}

// The sample history has a partly down day, so a bar split by share differs between its top and bottom
function previewHasSplitDay(canvas: HTMLCanvasElement): boolean {
  const ratio = window.devicePixelRatio;
  const context = canvas.getContext("2d")!;
  // Leaves out the rounded ends of the strip
  const row = (y: number) => context.getImageData(12 * ratio, y * ratio, canvas.width - 24 * ratio, 1).data.join();
  return row(8) !== row(39);
}

describe("Customizations Status Bars card", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("shows the stored bar colour, previews the unsaved choice, and saves it with the layout", async () => {
    const { screen, saved } = await renderCard({ barStyle: "FULL" });
    const canvas = () => screen.getByLabelText(/Status calendar showing/).element() as HTMLCanvasElement;

    await expect.element(screen.getByRole("radio", { name: /Worst status of the day/ })).toBeChecked();
    await expect.poll(() => canvas().width).toBeGreaterThan(300);
    await expect.poll(() => previewHasSplitDay(canvas())).toBe(false);

    await screen.getByRole("radio", { name: /Share of the day/ }).click();
    await expect.poll(() => previewHasSplitDay(canvas())).toBe(true);

    await screen.getByRole("button", { name: "Save Status Bars" }).click();
    await expect.poll(() => saved).toEqual([{ barLayout: "JOINED", barStyle: "PARTIAL" }]);
  });

  it("does not report success when the save fails", async () => {
    const { screen } = await renderCard({}, { error: "Invalid value for key: barStyle" });

    await screen.getByRole("button", { name: "Save Status Bars" }).click();

    await expect.poll(() => toast.error).toHaveBeenCalledWith("Invalid value for key: barStyle");
    expect(toast.success).not.toHaveBeenCalled();
  });
});
