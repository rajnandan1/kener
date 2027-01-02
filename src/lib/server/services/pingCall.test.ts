import { describe, expect, it, vi } from "vitest";

const ping = vi.hoisted(() => vi.fn());
vi.mock("../ping.js", () => ({ Ping: ping }));

import PingCall from "./pingCall";

const check = async (alive: boolean, latency: number, pingEval?: string) => {
  ping.mockResolvedValue({ alive, latency });
  const hosts = [{ type: "IP4" as const, host: "192.0.2.1", timeout: 1000, count: 1 }];
  return (await new PingCall({ tag: "ping", type_data: { hosts, pingEval } }).execute()).latency;
};
const returnsThree = `(async function () { return { status: "DOWN", latency: 3 }; })`;

describe("the value of a ping check", () => {
  it.each([
    ["no reply to the default eval", false, undefined, null],
    ["a reply in 0 ms", true, undefined, 0],
    ["no reply and another number from the eval", false, returnsThree, 3],
  ])("with %s", async (_name, alive, pingEval, expected) => {
    expect(await check(alive, 0, pingEval)).toBe(expected);
  });
});
