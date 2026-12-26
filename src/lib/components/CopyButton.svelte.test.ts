import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRawSnippet } from "svelte";
import { get } from "svelte/store";
import { availableLocalesList, i18n } from "$lib/stores/i18n";
import { render } from "vitest-browser-svelte";
import CopyButton from "./CopyButton.svelte";

// The clipboard is spied on rather than read back: headless Chromium does not
// grant clipboard-read permission, and the component's contract is "calls
// navigator.clipboard.writeText and flips to the copied state".
describe("CopyButton", () => {
  beforeAll(() => {
    // navigator.clipboard only exists in secure contexts; provide a minimal
    // stand-in when absent so the spies below always have a target.
    if (!("clipboard" in navigator)) {
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async () => {} },
        configurable: true,
      });
    }
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.loadTranslations("en");
  });

  afterEach(() => {
    vi.useRealTimers();
    i18n.reset();
  });

  it("copies the text prop and shows the copied state on click", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);

    const screen = await render(CopyButton, { text: "copy-me" });
    const copiedTooltip = screen.getByText("Copied");

    await expect.element(screen.getByRole("button", { name: "Copy", exact: true })).toBeVisible();

    // Hidden before the click (class-based visibility)
    await expect.element(copiedTooltip).toHaveClass(/opacity-0/);

    // A slow browser round trip must not consume the one-second feedback window.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await screen.getByRole("button").click();

    expect(writeText).toHaveBeenCalledExactlyOnceWith("copy-me");
    await expect.element(copiedTooltip).toHaveClass(/scale-100/);
    await expect.element(screen.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
  });

  it("uses the visible sitemap label before copying and restores it after feedback", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const text = "https://example.test/sitemap.xml";
    const children = createRawSnippet(() => ({ render: () => "<span>Copy URL</span>" }));
    const screen = await render(CopyButton, { text, size: "default", children });
    const button = screen.getByRole("button");

    await expect.element(button).toHaveAccessibleName("Copy URL");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await button.click();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(text);
    await expect.element(button).toHaveAccessibleName("Copied");
    await vi.advanceTimersByTimeAsync(1000);
    await expect.element(button).toHaveAccessibleName("Copy URL");
  });

  it.each(["icon", "icon-sm"] as const)("keeps a name for %s buttons with an icon child", async (size) => {
    const children = createRawSnippet(() => ({ render: () => '<svg aria-hidden="true"></svg>' }));
    const screen = await render(CopyButton, { size, children });
    await expect.element(screen.getByRole("button")).toHaveAccessibleName("Copy");
  });

  it.each(availableLocalesList)("uses the public $code labels before and after copying", async ({ code }) => {
    await i18n.loadTranslations(code);
    const { translations, currentLocale } = get(i18n);
    expect(currentLocale).toBe(code);
    expect(translations.Copy?.trim()).toBeTruthy();
    expect(translations.Copied?.trim()).toBeTruthy();
    const screen = await render(CopyButton, { text: "example" });
    const button = screen.getByRole("button");
    await expect.element(button).toHaveAccessibleName(translations.Copy);
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await button.click();
    await expect.element(button).toHaveAccessibleName(translations.Copied);
    await vi.advanceTimersByTimeAsync(1000);
    await expect.element(button).toHaveAccessibleName(translations.Copy);
  });

  it("keeps a descriptive public title as the accessible name", async () => {
    await i18n.loadTranslations("fr");
    const screen = await render(CopyButton, { text: "example", title: "Copy badge link" });
    await expect.element(screen.getByRole("button", { name: "Copy badge link" })).toBeVisible();
  });

  it("invokes the onclick callback", async () => {
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const onclick = vi.fn();

    const screen = await render(CopyButton, { text: "x", onclick });
    await screen.getByRole("button").click();

    expect(onclick).toHaveBeenCalledOnce();
  });

  it("does not touch the clipboard when no text is provided", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);

    const screen = await render(CopyButton, {});
    await screen.getByRole("button").click();

    expect(writeText).not.toHaveBeenCalled();
  });
});
