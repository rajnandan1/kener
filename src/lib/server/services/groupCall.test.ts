import { describe, expect, it, vi } from "vitest";

const { latest } = vi.hoisted(() => ({ latest: vi.fn() }));
vi.mock("../cache/setGet.js", () => ({ GetLastMonitoringValue: latest }));
vi.mock("../controllers/controller.js", () => ({ GetLatestMonitoringData: vi.fn() }));

import GroupCall from "./groupCall";
import type { GroupMonitor } from "../types/monitor";

const run = async (latencyCalculation: "AVG" | "MAX" | "MIN", latencies: (number | null)[]) => {
  const monitors = latencies.map((_, i) => ({ tag: `m${i}`, weight: 1 / latencies.length }));
  latest.mockImplementation(async (tag: string) => ({ status: "UP", latency: latencies[Number(tag.slice(1))] }));
  const group = { tag: "g", type_data: { monitors, latencyCalculation } } as unknown as GroupMonitor;
  return (await new GroupCall(group).execute(60)).latency;
};

describe("GroupCall value", () => {
  it.each([
    ["AVG", 15],
    ["MAX", 20],
    ["MIN", 10],
  ] as const)("leaves a member without a reading out of %s", async (calculation, expected) => {
    expect(await run(calculation, [10, null, 20])).toBe(expected);
  });

  it.each(["AVG", "MAX", "MIN"] as const)("keeps readings of 0 in %s", async (calculation) => {
    expect(await run(calculation, [0, 0])).toBe(0);
  });

  it.each(["AVG", "MAX", "MIN"] as const)("is null for %s when no member has a reading", async (calculation) => {
    expect(await run(calculation, [null, null])).toBeNull();
  });
});
