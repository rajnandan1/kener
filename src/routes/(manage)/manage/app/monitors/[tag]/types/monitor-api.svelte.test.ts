import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-svelte";
// svelte-codemirror-editor CSS fails to load under the tailwind vite plugin in browser tests
vi.mock("svelte-codemirror-editor", () => ({ default: () => {} }));
import MonitorApi from "./monitor-api.svelte";

describe("the headers of an API monitor", () => {
  // A stored header list that is not a list reads back as this text
  it("shows a form when the stored headers are a mask", async () => {
    const data = $state({ url: "https://example.com", headers: "********" });
    const screen = await render(MonitorApi, { data });
    await expect.element(screen.getByLabelText(/^URL/)).toHaveValue("https://example.com");
  });

  it("removes the middle header and keeps the other two", async () => {
    const headers = ["a", "b", "c"].map((key) => ({ key, value: `${key}-value` }));
    const data = $state({ url: "https://example.com", headers });
    const screen = await render(MonitorApi, { data });

    await screen.getByRole("button", { name: "Remove header" }).nth(1).click();

    expect(data.headers).toEqual([headers[0], headers[2]]);
    await expect.element(screen.getByLabelText("header key").nth(1)).toHaveValue("c");
    await expect.element(screen.getByLabelText("header value").nth(1)).toHaveValue("c-value");
  });
});

describe("the token request of an API monitor", () => {
  it("is not added to a monitor without one", async () => {
    const data = $state<Record<string, unknown>>({ url: "https://example.com" });
    await render(MonitorApi, { data });
    expect(data).not.toHaveProperty("token_request");
  });

  it("is added with the OAuth body by the switch, and removed by it", async () => {
    const data = $state<Record<string, unknown>>({ url: "https://example.com" });
    const screen = await render(MonitorApi, { data });
    const toggle = screen.getByRole("switch", { name: "Get an access token first" });

    await toggle.click();
    await expect.element(screen.getByLabelText("Token URL")).toBeInTheDocument();
    expect(data.token_request).toEqual({
      url: "",
      headers: [],
      body: "grant_type=client_credentials&client_id=$OAUTH_CLIENT_ID&client_secret=$OAUTH_CLIENT_SECRET",
      token_path: "access_token",
    });

    await screen.getByRole("button", { name: "Add token request header" }).click();
    await screen.getByLabelText("token request header key").fill("Accept");
    expect(data.token_request).toMatchObject({ headers: [{ key: "Accept", value: "" }] });

    await toggle.click();
    await expect.element(screen.getByLabelText("Token URL")).not.toBeInTheDocument();
    expect(data).not.toHaveProperty("token_request");
  });
});
