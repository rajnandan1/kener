import { afterEach, describe, expect, it, vi } from "vitest";
import DNSResolver from "./dns";
import DnsCall from "./services/dnsCall";

const A = 1;
const CNAME = 5;
const alias = { name: "www.example.com", type: CNAME, ttl: 300, domain: "site.cdn.example" };
const address = { name: "site.cdn.example", type: A, ttl: 60, address: "192.0.2.10" };
const nameServers = ["ns1.example.com", "ns2.example.com"];

/** Answers each nameserver from `zone`, and 8.8.8.8 (no nameserver given) from `resolver`. */
const mockDns = (zone: unknown[], resolver: unknown[]) => {
  vi.spyOn(DNSResolver.prototype, "getAuthoritativeNameServers").mockResolvedValue(nameServers);
  return vi
    .spyOn(DNSResolver.prototype, "query")
    .mockImplementation(async (_domain, _type, ns) => ({ answers: ns ? zone : resolver }) as never);
};
const check = (lookupRecord: string, value: string) =>
  new DnsCall({
    tag: "dns",
    type_data: { host: "www.example.com", lookupRecord, matchType: "ANY", values: [value] },
  } as never).execute();

afterEach(() => vi.restoreAllMocks());

describe("a DNS monitor on a host that is a CNAME", () => {
  it("is UP when the target is in another zone", async () => {
    const query = mockDns([alias], [alias, address]);
    expect(await check("A", "192.0.2.10")).toMatchObject({ status: "UP" });
    expect(query.mock.calls.map(([, , ns]) => ns)).toEqual(["ns1.example.com", undefined]);
  });

  it("keeps the authoritative answer when it holds the address", async () => {
    const query = mockDns([alias, address], []);
    expect(await check("A", "192.0.2.10")).toMatchObject({ status: "UP" });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("compares the CNAME itself when the monitor asks for it", async () => {
    const query = mockDns([alias], []);
    expect(await check("CNAME", "site.cdn.example")).toMatchObject({ status: "UP" });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("is DOWN when the target has no address", async () => {
    mockDns([alias], [alias]);
    expect(await check("A", "192.0.2.10")).toMatchObject({ status: "DOWN" });
  });
});
