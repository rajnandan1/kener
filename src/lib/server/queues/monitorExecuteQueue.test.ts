import { expect, it, vi } from "vitest";

const { Worker } = vi.hoisted(() => ({
  Worker: vi.fn(function () {
    return { on: vi.fn() };
  }),
}));
vi.mock("bullmq", () => ({
  Worker,
  Queue: class {
    constructor(public name: string) {}
    add = vi.fn();
  },
}));
vi.mock("$lib/server/redisConnector", () => ({ redisIOConnection: () => ({}) }));
vi.mock("$lib/server/db/db", () => ({ default: {} }));

import type { MonitorRecordTyped } from "../types/db.js";
import type { MonitoringResult } from "../types/monitor.js";
import monitorExecuteQueue from "./monitorExecuteQueue";
import monitorResponseQueue from "./monitorResponseQueue";

it("runs 50 monitor checks at once and leaves the other queues at 5", async () => {
  await monitorExecuteQueue.push({ tag: "api" } as MonitorRecordTyped, 60);
  await monitorResponseQueue.push("api", 60, {} as MonitoringResult);

  const concurrency = Worker.mock.calls.map(([name, , options]: unknown[]) => [
    name,
    (options as { concurrency: number }).concurrency,
  ]);
  expect(concurrency).toEqual([
    ["monitorExecuteQueue", 50],
    ["monitorResponseQueue", 5],
  ]);
});
