import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HeartbeatMonitor, HeartbeatMonitorTypeData } from "../types/monitor";

// The real cache functions on a Redis stand-in that knows EX and NX.
const { redis, search } = vi.hoisted(() => {
  const entries = new Map<string, { value: string; expiresAt: number }>();
  const get = (key: string) => {
    const entry = entries.get(key);
    return entry && entry.expiresAt > Date.now() ? entry : undefined;
  };
  return {
    search: vi.fn(),
    redis: {
      clear: () => entries.clear(),
      secondsLeft: (key: string) => (get(key)!.expiresAt - Date.now()) / 1000,
      get: async (key: string) => get(key)?.value ?? null,
      set: vi.fn(async (key: string, value: string, _ex: "EX", ttl: number, nx?: "NX") => {
        if (nx && get(key)) return null;
        entries.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
        return "OK";
      }),
    },
  };
});
vi.mock("../redisConnector.js", () => ({ redisIOConnection: () => redis }));
vi.mock("../controllers/monitorsController.js", () => ({ GetLastHeartbeat: search }));

import HeartbeatCall from "./heartbeatCall";
import { SetLastHeartbeat } from "../cache/setGet.js";

const NOW = new Date("2026-01-01T12:00:00Z");
const nowSec = NOW.getTime() / 1000;
const KEY = "kener:cache:last_heartbeat:hb";

const check = (id = 1) =>
  new HeartbeatCall({ id, tag: "hb", type_data: {} as HeartbeatMonitorTypeData } as HeartbeatMonitor).execute();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  redis.clear();
  search.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("HeartbeatCall.execute when Redis has no heartbeat", () => {
  it.each([
    ["no heartbeat", undefined, { status: "NO_DATA", error_message: "No heartbeat received yet" }],
    ["an old heartbeat", { timestamp: nowSec - 3600 }, { status: "DOWN", latency: 3_600_000 }],
  ])("searches the database once an hour and gives the same result for %s", async (_name, row, expected) => {
    search.mockResolvedValue(row);

    const first = await check();
    expect(first).toMatchObject(expected);
    expect(await check()).toEqual(first);
    expect(search).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(3600 * 1000);
    expect((await check()).status).toBe(first.status);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("keeps a heartbeat that arrives during the search, with its 45 days", async () => {
    search.mockImplementation(async () => {
      await SetLastHeartbeat("hb", nowSec);
      return undefined;
    });

    await check();

    expect((await check()).status).toBe("UP");
    expect(redis.secondsLeft(KEY)).toBe(45 * 86400);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("does not use the kept result of a deleted monitor for a new one with its tag", async () => {
    search.mockResolvedValueOnce({ timestamp: nowSec });

    await check(1);

    expect((await check(2)).status).toBe("NO_DATA");
  });

  it.each([
    ["refuses the write", () => Promise.reject(new Error("OOM command not allowed"))],
    ["does not answer the write", () => new Promise<never>(() => {})],
  ])("gives the result when Redis %s", async (_name, answer) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    redis.set.mockImplementationOnce(answer);
    search.mockResolvedValue({ timestamp: nowSec });

    expect((await check()).status).toBe("UP");
  });
});
