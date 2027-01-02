import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import type { MaintenanceEventsMonitorList } from "$lib/server/types/db";
import MaintenanceItem from "./MaintenanceItem.svelte";

const update = (id: number, message: string) => ({
  id,
  event_id: 9,
  message,
  posted_at: 1768478400 + id,
  created_at: "",
  updated_at: "",
});

const maintenance = (updates: MaintenanceEventsMonitorList["updates"]): MaintenanceEventsMonitorList => ({
  id: 9,
  title: "Database upgrade",
  status: "ONGOING",
  description: null,
  start_date_time: 1768478400,
  end_date_time: 1768482000,
  is_global: "YES",
  monitors: [],
  updates,
  created_at: "",
  updated_at: "",
});
const TWO = [update(2, "Still **working**"), update(1, "Started late")];

describe("MaintenanceItem", () => {
  it("shows no updates block for an event without updates", async () => {
    const screen = await render(MaintenanceItem, { maintenance: maintenance([]) });

    await expect.element(screen.getByText("Database upgrade")).toBeInTheDocument();
    await expect.element(screen.getByText(/Updates/)).not.toBeInTheDocument();
    await expect.element(screen.getByRole("button", { name: "Updates" })).not.toBeInTheDocument();
  });

  it("shows the count and the rendered updates in the given order", async () => {
    const screen = await render(MaintenanceItem, { maintenance: maintenance(TWO) });

    await expect.element(screen.getByText("2 Updates")).toBeInTheDocument();
    await expect.element(screen.getByText("working")).toBeInTheDocument();
    expect(screen.getByText("working").element().tagName).toBe("STRONG");
    expect(screen.container.textContent).toMatch(/Still working[\s\S]*Started late/);
  });

  it("hides and shows the updates with the button", async () => {
    const screen = await render(MaintenanceItem, { maintenance: maintenance(TWO) });
    const button = screen.getByRole("button", { name: "Updates" });
    await expect.element(button).toHaveAttribute("aria-expanded", "true");

    await button.click();
    await expect.element(button).toHaveAttribute("aria-expanded", "false");
    await expect.element(screen.getByText("Started late")).not.toBeInTheDocument();

    await button.click();
    await expect.element(screen.getByText("Started late")).toBeInTheDocument();
  });

  it("shows only the count with showUpdates={false}", async () => {
    const screen = await render(MaintenanceItem, { maintenance: maintenance(TWO), showUpdates: false });

    await expect.element(screen.getByText("2 Updates")).toBeInTheDocument();
    await expect.element(screen.getByText("Started late")).not.toBeInTheDocument();
  });

  it("shows neither the count nor the updates with showSummary={false}", async () => {
    const screen = await render(MaintenanceItem, { maintenance: maintenance(TWO), showSummary: false });

    await expect.element(screen.getByText("Database upgrade")).toBeInTheDocument();
    await expect.element(screen.getByText("2 Updates")).not.toBeInTheDocument();
    await expect.element(screen.getByText("Started late")).not.toBeInTheDocument();
  });

  it("removes a script from an update", async () => {
    const screen = await render(MaintenanceItem, {
      maintenance: maintenance([update(1, 'Before <img src="x" onerror="window.hacked = true"> after')]),
    });

    await expect.element(screen.getByText(/Before/)).toBeInTheDocument();
    expect(screen.container.innerHTML).not.toContain("onerror");
    expect("hacked" in window).toBe(false);
  });
});
