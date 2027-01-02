import { beforeAll, describe, expect, it, vi } from "vitest";
import type { MonitoringResult } from "../types/monitor";

const { check, incidents, processor, push } = vi.hoisted(() => ({
  check: vi.fn(),
  incidents: vi.fn(),
  processor: { run: undefined as undefined | ((job: unknown) => Promise<Record<number, MonitoringResult>>) },
  push: vi.fn(),
}));
vi.mock("./q.js", () => ({
  default: {
    createQueue: () => ({ add: async () => {} }),
    createWorker: (_queue: unknown, run: NonNullable<typeof processor.run>) => {
      processor.run = run;
      return { on: () => {} };
    },
  },
}));
vi.mock("./monitorResponseQueue", () => ({ default: { push } }));
vi.mock("../services/service.js", () => ({
  default: class {
    execute = check;
  },
}));
vi.mock("../db/db.js", () => ({
  default: { getIncidentsByMonitorTagRealtime: incidents, getMaintenancesByMonitorTagRealtime: async () => [] },
}));

import { push as schedule } from "./monitorExecuteQueue";

const TS = 1_700_000_040;
const run = async (monitor: { default_status?: string } = {}) =>
  (await processor.run!({ data: { monitor: { tag: "t", ...monitor }, ts: TS } }))[TS];

beforeAll(async () => {
  await schedule({ tag: "t" } as Parameters<typeof schedule>[0], TS);
});

describe("the value of an incident row", () => {
  it.each([12, 0, -4.5])("keeps the reading %s of the check", async (latency) => {
    incidents.mockResolvedValue([{ monitor_impact: "DOWN" }]);
    check.mockResolvedValue({ status: "UP", latency, type: "REALTIME" });

    expect(await run()).toMatchObject({ status: "DOWN", type: "INCIDENT", latency });
  });

  it("is null when the check got no reading", async () => {
    incidents.mockResolvedValue([{ monitor_impact: "DOWN" }]);
    check.mockResolvedValue({ status: "DOWN", latency: null, type: "ERROR" });

    expect(await run()).toMatchObject({ type: "INCIDENT", latency: null });
  });

  it("is null for a default status without a check result", async () => {
    incidents.mockResolvedValue([]);
    check.mockResolvedValue(null);

    expect(await run({ default_status: "UP" })).toMatchObject({ type: "DEFAULT", latency: null });
  });
});
