import { readable } from "svelte/store";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
import { i18n } from "$lib/stores/i18n";

const error = vi.hoisted(() => ({ status: 404, message: "" }));
vi.mock("$app/stores", () => ({
  page: { subscribe: (run: (value: unknown) => void) => readable({ status: error.status, error }).subscribe(run) },
}));

const { default: ErrorPage } = await import("./+error.svelte");

const show = async (message: string, status = 404) => {
  Object.assign(error, { status, message });
  return (await render(ErrorPage)).container.textContent;
};

describe("public error page", () => {
  beforeEach(() => i18n.loadTranslations("nl"));

  it("translates the message of a public route and both buttons", async () => {
    const text = await show("Monitor not found");
    expect(text).toContain("Monitor niet gevonden");
    expect(text).toContain("Terug");
    expect(text).toContain("Startpagina");
  });

  it("translates the default text of an error without a message", async () => {
    expect(await show("", 500)).toContain("Er ging iets mis aan onze kant. Probeer het later opnieuw.");
  });

  it("shows a message without a translation as it is", async () => {
    expect(await show("Some other error")).toContain("Some other error");
  });
});
