import { describe, expect, it, vi } from "vitest";

vi.mock("$lib/server/db/db", () => ({ default: {} }));
vi.mock("$lib/server/controllers/monitorsController", () => ({ AttachSslCacheFields: vi.fn() }));
vi.mock("$lib/zonedClock", async (importOriginal) => {
  const original = await importOriginal<typeof import("$lib/zonedClock")>();
  return { ...original, localDayStarts: vi.fn(original.localDayStarts) };
});

import { localDayStarts } from "$lib/zonedClock";
import { getDayStarts, publicServiceUrl } from "./shared";

it("keeps one cached formatter per timezone, whatever letter case a visitor sends", () => {
  const end = Date.parse("2026-03-09T00:00:00-04:00") / 1000;
  const spellings = ["America/New_York", "america/new_york", "AMERICA/NEW_YORK"];
  for (const timezone of spellings) expect(getDayStarts(1, end, timezone)).toEqual([end - 23 * 3600, end]);
  expect(new Set(vi.mocked(localDayStarts).mock.calls.map(([timezone]) => timezone))).toEqual(
    new Set(["America/New_York"]),
  );
});

it.each([-1e15, -1e11, 0, 1e11, 1e13, Number.MAX_SAFE_INTEGER])(
  "gives whole numbers when the day ends at %d",
  (end) => {
    const starts = getDayStarts(3, end, "America/New_York");
    expect(starts).toHaveLength(4);
    expect(starts.every(Number.isSafeInteger)).toBe(true);
  },
);

describe("publicServiceUrl", () => {
  it("links absolute http and https URLs", () => {
    expect(publicServiceUrl("https://example.com/health")).toBe("https://example.com/health");
    expect(publicServiceUrl("http://example.com")).toBe("http://example.com/");
  });

  it("removes a user name and password and keeps the query string", () => {
    expect(publicServiceUrl("https://alice:s3cret@example.com/p?id=1#a")).toBe("https://example.com/p?id=1#a");
    expect(publicServiceUrl("https://alice@example.com")).toBe("https://example.com/");
  });

  it.each([null, undefined, "", "javascript:alert(1)", "data:text/html,hi", "/relative/path", "not a url"])(
    "returns null for %j",
    (value) => {
      expect(publicServiceUrl(value)).toBeNull();
    },
  );
});
