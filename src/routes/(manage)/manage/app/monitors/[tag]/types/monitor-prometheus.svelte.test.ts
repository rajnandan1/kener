import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import MonitorPrometheus from "./monitor-prometheus.svelte";

async function form(saved: Record<string, unknown> = {}) {
  const data = $state<Record<string, any>>({ url: "http://prom", query: "up", ...saved });
  const screen = await render(MonitorPrometheus, { data });
  const type = (field: "unit" | "decimals" | "label", value: string) => {
    const input = screen.container.querySelector<HTMLInputElement>(`#prom-display-${field}`)!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  return { data, type };
}

describe("Prometheus value display inputs", () => {
  it("adds display with a number for decimals, and keeps 0", async () => {
    const { data, type } = await form();
    type("unit", "°C");
    type("decimals", "0");
    type("label", "Inlet");

    expect($state.snapshot(data.display)).toEqual({ unit: "°C", decimals: 0, label: "Inlet" });
  });

  it("removes each emptied field, then display itself", async () => {
    const { data, type } = await form({ display: { unit: "°C", decimals: 1, label: "Inlet" } });

    type("decimals", "");
    expect($state.snapshot(data.display)).toEqual({ unit: "°C", label: "Inlet" });

    type("unit", "");
    type("label", "");
    expect("display" in data).toBe(false);
  });
});
