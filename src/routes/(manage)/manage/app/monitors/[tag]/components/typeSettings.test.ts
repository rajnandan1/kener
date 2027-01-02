import { describe, expect, it } from "vitest";
import { IsTypeSettingsValid } from "./typeSettings";

describe("IsTypeSettingsValid", () => {
  it.each([80, "80", 80.5, "80.5", "0x50", "8e1", "$PORT", null, undefined])(
    "applies the same port rule to all five monitor types for %j",
    (port) => {
      const host = "127.0.0.1";
      const target = { host, port, timeout: 10000 };
      const valid = port === 80 || port === "80";
      expect(IsTypeSettingsValid("TCP", { hosts: [{ ...target, type: "IP4" }] })).toBe(valid);
      expect(IsTypeSettingsValid("SSL", { ...target, degradedRemainingHours: 168, downRemainingHours: 24 })).toBe(
        valid,
      );
      expect(IsTypeSettingsValid("GRPC", target)).toBe(valid);
      expect(IsTypeSettingsValid("GAMEDIG", { ...target, gameId: "minecraft" })).toBe(valid);
      if (port != null) expect(IsTypeSettingsValid("DNS", { ...dns, tlsPort: port })).toBe(valid);
    },
  );

  const dns = {
    host: "example.com",
    nameServer: "1.1.1.1",
    transport: "TLS",
    lookupRecord: "A",
    values: ["192.0.2.1"],
  };

  it("uses the default TLS port when the DNS port is missing or empty", () => {
    expect(IsTypeSettingsValid("DNS", dns)).toBe(true);
    expect(IsTypeSettingsValid("DNS", { ...dns, tlsPort: null })).toBe(true);
    expect(IsTypeSettingsValid("DNS", { ...dns, tlsPort: undefined })).toBe(true);
  });

  it.each([
    ["postgresql://u:p@db/x", true],
    ["postgres://u:p@db/x", true],
    ["mysql://u:p@db/x", true],
    ["postgre://u:p@db/x", false],
    ["db.example.com:5432", false],
  ])("answers for the SQL connection string %s with %s", (connectionString, valid) => {
    const typeData = { dbType: "pg", connectionString, query: "SELECT 1", timeout: 5000 };
    expect(IsTypeSettingsValid("SQL", typeData)).toBe(valid);
  });

  it.each([
    ["", undefined, false],
    ["not a url", undefined, false],
    ["https://auth.example.com/token", undefined, true],
    ["$TOKEN_URL", undefined, true],
    ["********", "********", true],
  ])("answers for the API token URL %j with %s stored: %s", (url, tokenUrl, valid) => {
    const typeData = { url: "https://example.com", timeout: 5000, token_request: { url } };
    expect(IsTypeSettingsValid("API", typeData, { tokenUrl })).toBe(valid);
  });

  // One final dot is the DNS root
  it.each([
    ["example.com", true],
    ["example.com.", true],
    ["_dmarc.example.com.", true],
    ["example.com..", false],
    [".", false],
    ["example.", false],
  ])("answers for the DNS record name %s with %s", (host, valid) => {
    const typeData = { host, lookupRecord: "A", values: ["192.0.2.1"] };
    expect(IsTypeSettingsValid("DNS", typeData)).toBe(valid);
  });
});
