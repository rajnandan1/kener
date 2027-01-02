import { describe, expect, it } from "vitest";
import { getGroupMemberTags, getUnselectedGroupMemberTags } from "./group-members.js";

const monitors = [
  { tag: "api", monitor_type: "API", type_data: "{}" },
  { tag: "db", monitor_type: "SQL", type_data: "{}" },
  { tag: "cache", monitor_type: "TCP", type_data: "{}" },
  {
    tag: "core-group",
    monitor_type: "GROUP",
    type_data: JSON.stringify({
      monitors: [
        { tag: "api", weight: 0.5 },
        { tag: "db", weight: 0.3 },
        { tag: "api", weight: 0.1 },
        { tag: "deleted-monitor", weight: 0.1 },
      ],
    }),
  },
];

describe("getGroupMemberTags", () => {
  it("extracts unique available member tags from a GROUP monitor", () => {
    expect(getGroupMemberTags(monitors[3], monitors)).toEqual(["api", "db"]);
  });

  it("returns empty array for non-GROUP monitors", () => {
    expect(getGroupMemberTags(monitors[0], monitors)).toEqual([]);
  });

  it("returns empty array for undefined monitor or invalid JSON", () => {
    expect(getGroupMemberTags(undefined, monitors)).toEqual([]);
    expect(getGroupMemberTags({ monitor_type: "GROUP", type_data: "not-json" }, monitors)).toEqual([]);
    expect(getGroupMemberTags({ monitor_type: "GROUP", type_data: JSON.stringify({}) }, monitors)).toEqual([]);
  });

  it("ignores blank or non-string member tags", () => {
    const group = {
      monitor_type: "GROUP",
      type_data: JSON.stringify({
        monitors: [{ tag: "" }, { tag: "  " }, { tag: 123 }, { tag: "cache" }],
      }),
    };
    expect(getGroupMemberTags(group, monitors)).toEqual(["cache"]);
  });

  it("matches member tags exactly without trimming whitespace", () => {
    const group = {
      monitor_type: "GROUP",
      type_data: JSON.stringify({
        monitors: [{ tag: " api" }, { tag: "api " }, { tag: " api " }, { tag: "db" }],
      }),
    };
    expect(getGroupMemberTags(group, monitors)).toEqual(["db"]);
  });

  it("returns all valid member tags when availableMonitors is omitted", () => {
    expect(getGroupMemberTags(monitors[3])).toEqual(["api", "db", "deleted-monitor"]);
  });
});

describe("getUnselectedGroupMemberTags", () => {
  it("skips members already selected on the incident", () => {
    expect(getUnselectedGroupMemberTags("core-group", monitors, ["core-group", "api"])).toEqual(["db"]);
  });

  it("returns empty array when all members are already selected", () => {
    expect(getUnselectedGroupMemberTags("core-group", monitors, ["core-group", "api", "db"])).toEqual([]);
  });

  it("returns empty array for non-group or unknown monitor tags", () => {
    expect(getUnselectedGroupMemberTags("api", monitors, [])).toEqual([]);
    expect(getUnselectedGroupMemberTags("missing", monitors, [])).toEqual([]);
  });
});
