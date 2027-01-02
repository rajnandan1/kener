import { describe, expect, it } from "vitest";
import { IsTypeSettingsValid } from "./typeSettings";

describe("IsTypeSettingsValid", () => {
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
