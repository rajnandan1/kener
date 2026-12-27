import { describe, expect, it, vi } from "vitest";

const ping = vi.hoisted(() => vi.fn());
vi.mock("../ping.js", () => ({ Ping: ping }));

import PingCall from "./pingCall";

const check = async (alive: boolean, pingEval: string, unit?: string) => {
  ping.mockResolvedValue({ alive, latencies: [] });
  const monitor = {
    tag: "ping",
    type_data: { hosts: [{ type: "IP4" as const, host: "192.0.2.1", timeout: 1000, count: 1 }], pingEval },
    monitor_settings_json: unit === undefined ? null : JSON.stringify({ value_display: { unit } }),
  };
  return (await new PingCall(monitor).execute()).latency;
};
const returns = (latency: number) => `(async function () { return { status: "DOWN", latency: ${latency} }; })`;

describe("the value of a ping check", () => {
  it.each([
    ["no reply and a 0 from the eval", false, 0, undefined, null],
    ["no reply and another number", false, 3, undefined, 3],
    ["no reply and a 0 on a monitor with a unit", false, 0, "hosts", 0],
    ["a reply and a 0", true, 0, undefined, 0],
  ])("with %s", async (_name, alive, latency, unit, expected) => {
    expect(await check(alive, returns(latency), unit)).toBe(expected);
  });
});
