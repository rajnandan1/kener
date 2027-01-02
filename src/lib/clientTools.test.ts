import { describe, it, expect } from "vitest";
import type { EventDisplaySettings } from "$lib/types/site";
import {
  IsValidDnsResolver,
  IsValidHost,
  ParseLatency,
  ResolveMonitorLatencyDisplay,
  BuildLatencyDisplay,
  ResolveSslExpiresAtMs,
  GetSslSecurityState,
  FormatSslRemaining,
  ResolveEventListPlacement,
  ResolveGroupMemberDisplay,
  OwnValue,
  ResolveMonitorValueDisplay,
  FormatMonitorValue,
  IsValidPort,
  FormatServiceUrl,
} from "./clientTools";

describe("IsValidHost", () => {
  it.each([
    "example.com",
    "my-site.example.org",
    "xn--bcher-kva.de",
    "my--host.example.com",
    "example.xn--p1ai",
    "EXAMPLE.XN--P1AI",
  ])("accepts %s", (host) => {
    expect(IsValidHost(host)).toBe(true);
  });

  it.each([
    "",
    "localhost",
    "-bad.com",
    "bad-.com",
    "example.-com",
    "example.com-",
    "a..com",
    ".example.com",
    "example.com.",
    "example.123",
    "192.0.2.1",
    "example.c-m",
    "example.xn--",
    "example.xn--p1ai-",
  ])("refuses %j", (host) => {
    expect(IsValidHost(host)).toBe(false);
  });

  // A pattern that can backtrack takes seconds on this text
  it("answers a long text that does not match at once", () => {
    const start = performance.now();
    expect(IsValidHost("a-".repeat(50_000) + "!")).toBe(false);
    expect(IsValidHost("a.".repeat(50_000) + "!")).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("IsValidDnsResolver", () => {
  it("accepts valid IPv4, IPv6, and hostnames", () => {
    expect(IsValidDnsResolver("8.8.8.8")).toBe(true);
    expect(IsValidDnsResolver("2001:4860:4860::8888")).toBe(true);
    expect(IsValidDnsResolver("dns.google")).toBe(true);
  });

  it("rejects malformed IPv4 forms via the shared validator", () => {
    // Zero-padded octets and out-of-range values must not pass the IPv4 path.
    expect(IsValidDnsResolver("0000000000001.0.0.0")).toBe(false);
    expect(IsValidDnsResolver("256.0.0.1")).toBe(false);
    expect(IsValidDnsResolver("not a resolver")).toBe(false);
  });
});

describe("SSL certificate state", () => {
  const now = Date.parse("2026-01-01T00:00:00.000Z");
  const day = 86_400_000;

  it("reads the expiry only from expiry_at", () => {
    expect(ResolveSslExpiresAtMs({ expiry_at: "2026-03-01T00:00:00.000Z" })).toBe(
      Date.parse("2026-03-01T00:00:00.000Z"),
    );
    expect(ResolveSslExpiresAtMs({ expiry_at: null })).toBeNull();
    expect(ResolveSslExpiresAtMs({ expiry_at: "not a date" })).toBeNull();
    expect(ResolveSslExpiresAtMs(null)).toBeNull();
  });

  it("maps future, past, and missing expiry to secured, insecure, and unknown", () => {
    expect(GetSslSecurityState(now + day, now)).toBe("secured");
    expect(GetSslSecurityState(now - 1, now)).toBe("insecure");
    expect(GetSslSecurityState(now, now)).toBe("insecure");
    expect(GetSslSecurityState(null, now)).toBe("unknown");
    expect(GetSslSecurityState(now + day, now, false)).toBe("insecure");
    expect(GetSslSecurityState(null, now, false)).toBe("unknown");
  });

  it("formats remaining time in days, hours under a day, and 0h after expiry", () => {
    expect(FormatSslRemaining(now + 80.5 * day, now)).toBe("80.5d");
    expect(FormatSslRemaining(now + 5 * 3_600_000, now)).toBe("5.0h");
    expect(FormatSslRemaining(now - day, now)).toBe("0.0h");
    expect(FormatSslRemaining(null, now)).toBe("");
  });

  it("leaves ParseLatency unchanged for values above one day", () => {
    expect(ParseLatency(2 * day)).toBe("48.00h");
  });
});

describe("ResolveEventListPlacement", () => {
  it("keeps a stored placement", () => {
    expect(ResolveEventListPlacement({ showInlineEvents: true, eventListPlacement: "button" })).toBe("button");
    expect(ResolveEventListPlacement({ showInlineEvents: false, eventListPlacement: "aside" })).toBe("aside");
    expect(ResolveEventListPlacement({ showInlineEvents: true, eventListPlacement: "hidden" })).toBe("hidden");
  });

  it("derives the placement from showInlineEvents when none is stored", () => {
    expect(ResolveEventListPlacement({ showInlineEvents: true })).toBe("aside");
    expect(ResolveEventListPlacement({ showInlineEvents: false })).toBe("button");
    expect(ResolveEventListPlacement(null)).toBe("button");
  });

  it("ignores an unknown stored placement", () => {
    const settings = { showInlineEvents: true, eventListPlacement: "sidebar" } as unknown as EventDisplaySettings;
    expect(ResolveEventListPlacement(settings)).toBe("aside");
  });
});

describe("ResolveGroupMemberDisplay", () => {
  it("keeps INLINE and reads every other value as DRAWER", () => {
    expect(ResolveGroupMemberDisplay("INLINE")).toBe("INLINE");
    expect(ResolveGroupMemberDisplay("DRAWER")).toBe("DRAWER");
    expect(ResolveGroupMemberDisplay(undefined)).toBe("DRAWER");
    expect(ResolveGroupMemberDisplay("inline")).toBe("DRAWER");
  });
});

describe("OwnValue", () => {
  it("returns the value of an own key", () => {
    expect(OwnValue({ api: 1 }, "api")).toBe(1);
  });

  it("ignores names inherited from Object.prototype, such as the tag constructor", () => {
    const empty: Record<string, string> = {};
    expect(empty["constructor"]).toBe(Object);
    for (const key of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
      expect(OwnValue(empty, key)).toBeUndefined();
    }
  });

  it("returns the value stored under constructor when the record has it", () => {
    expect(OwnValue({ constructor: "up" } as Record<string, string>, "constructor")).toBe("up");
  });

  it("returns undefined for a missing record", () => {
    expect(OwnValue(undefined, "api")).toBeUndefined();
    expect(OwnValue(null, "api")).toBeUndefined();
  });
});

describe("ResolveMonitorValueDisplay", () => {
  const resolve = (value_display: unknown) => ResolveMonitorValueDisplay({ value_display });

  it("copies the three fields only, trimmed, from an object or a JSON string", () => {
    const settings = {
      uptime_formula_numerator: "up",
      value_display: { unit: " °C ", decimals: 1, label: " Inlet ", hide: true },
    };
    const expected = { unit: "°C", decimals: 1, label: "Inlet" };
    expect(ResolveMonitorValueDisplay(settings)).toEqual(expected);
    expect(ResolveMonitorValueDisplay(JSON.stringify(settings))).toEqual(expected);
  });

  it("keeps an empty unit and a label alone", () => {
    expect(resolve({ unit: "" })).toEqual({ unit: "" });
    expect(resolve({ label: "Response time" })).toEqual({ label: "Response time" });
  });

  it("drops each invalid field and keeps the valid ones", () => {
    expect(resolve({ unit: "x".repeat(17), label: "Queue" })).toEqual({ label: "Queue" });
    expect(resolve({ unit: "x".repeat(16), decimals: -1, label: "x".repeat(65) })).toEqual({ unit: "x".repeat(16) });
    expect(resolve({ unit: 5, label: "  " })).toBeNull();
    expect(resolve({ unit: "%", decimals: 7, label: {} })).toEqual({ unit: "%" });
    expect(resolve({ unit: "%", decimals: 1.5 })).toEqual({ unit: "%" });
    expect(resolve({ unit: "%", decimals: "1" })).toEqual({ unit: "%" });
  });

  it("drops a unit or label with a control character, which would break the badge SVG", () => {
    expect(resolve({ unit: "m\u0000s", label: "Queue" })).toEqual({ label: "Queue" });
    expect(resolve({ unit: "%", label: "Disk\u0007used" })).toEqual({ unit: "%" });
    expect(resolve({ unit: "\u007f", label: "a\nb" })).toBeNull();
  });

  it("drops decimals without a unit, because the value is then a time", () => {
    expect(resolve({ decimals: 2 })).toBeNull();
    expect(resolve({ decimals: 2, label: "Response time" })).toEqual({ label: "Response time" });
  });

  it.each([undefined, null, [], {}, "°C", 7])("returns null for value_display %j", (value_display) => {
    expect(resolve(value_display)).toBeNull();
  });

  it.each([undefined, null, [], 7, "not json", "null"])("returns null for settings %j", (settings) => {
    expect(ResolveMonitorValueDisplay(settings)).toBeNull();
  });
});

describe("FormatMonitorValue", () => {
  it.each([null, { label: "Response time" }])("formats a duration without a unit, display %j", (display) => {
    expect(FormatMonitorValue(17.3, display)).toBe("17ms");
    expect(FormatMonitorValue(1500, display)).toBe("1.50s");
    expect(FormatMonitorValue(0, display)).toBe("");
  });

  it.each([
    [17.3, "17.3 °C"],
    [1500, "1500 °C"],
    [0, "0 °C"],
    [-4.5, "-4.5 °C"],
    [0.42, "0.42 °C"],
    [17.129, "17.13 °C"],
    [-0.001, "0 °C"],
    [NaN, ""],
  ])("shows %s with at most 2 decimals", (value, text) => {
    expect(FormatMonitorValue(value, { unit: "°C" })).toBe(text);
  });

  it.each([
    [17, 1, "17.0 °C"],
    [-0.001, 0, "0 °C"],
    [-0.001, 2, "0.00 °C"],
    [-4.5, 3, "-4.500 °C"],
  ])("shows %s with %i decimals", (value, decimals, text) => {
    expect(FormatMonitorValue(value, { unit: "°C", decimals })).toBe(text);
  });

  it("puts one space before every unit, and none before an empty one", () => {
    expect(FormatMonitorValue(93, { unit: "%" })).toBe("93 %");
    expect(FormatMonitorValue(93, { unit: "" })).toBe("93");
  });
});

describe("IsValidPort", () => {
  it.each([1, 443, 65535, "443", " 443 "])("accepts %j", (port) => {
    expect(IsValidPort(port)).toBe(true);
  });

  it.each([0, 65536, 443.5, NaN, "", "443.5", "0x1bb", "4.43e2", "-443", "443a"])("refuses %j", (port) => {
    expect(IsValidPort(port)).toBe(false);
  });
});

describe("ResolveMonitorLatencyDisplay", () => {
  const averageOnly = { current: false, avg: true, min: false, max: false };

  it.each([undefined, null, "avg", 1, [], {}, { avg: "yes", min: 1 }])("gives the average only for %j", (value) => {
    expect(ResolveMonitorLatencyDisplay(value)).toEqual(averageOnly);
  });

  it("keeps each saved flag and defaults the rest", () => {
    expect(ResolveMonitorLatencyDisplay({ min: true })).toEqual({ ...averageOnly, min: true });
    expect(ResolveMonitorLatencyDisplay({ avg: false })).toEqual({ ...averageOnly, avg: false });
  });
});

describe("BuildLatencyDisplay", () => {
  const values = { current: "123ms", avg: "250ms", min: "10ms", max: "900ms" };
  const labels = { current: "now:", avg: "avg:", min: "min:", max: "max:" };
  const all = { current: true, avg: true, min: true, max: true };
  const parts = (display = all, shown = values) =>
    BuildLatencyDisplay(display, shown, labels).map(({ label, value }) => [label, value]);

  it("lists current, avg, min and max in that order", () => {
    expect(parts()).toEqual([
      ["now:", "123ms"],
      ["avg:", "250ms"],
      ["min:", "10ms"],
      ["max:", "900ms"],
    ]);
  });

  it("leaves out a value that is off or empty", () => {
    expect(parts({ ...all, avg: false }, { ...values, current: "" })).toEqual([
      ["min:", "10ms"],
      ["max:", "900ms"],
    ]);
    expect(parts({ current: false, avg: false, min: false, max: false })).toEqual([]);
  });
});

describe("FormatServiceUrl", () => {
  it("shows the host and path without the scheme or a trailing slash", () => {
    expect(FormatServiceUrl("https://status.example.com/")).toBe("status.example.com");
    expect(FormatServiceUrl("https://example.com/api/health")).toBe("example.com/api/health");
    expect(FormatServiceUrl("http://example.com:8080/")).toBe("example.com:8080");
  });

  it("returns an unparseable value unchanged", () => {
    expect(FormatServiceUrl("not a url")).toBe("not a url");
  });
});
