import { describe, expect, it, vi } from "vitest";
import { GroupMembersForViewer, MemberTags, SplitGroupMembers } from "./groupMembers";

const row = (tag: string, is_hidden = "NO") => ({ tag, is_hidden });

describe("MemberTags", () => {
  it("keeps each non-empty string tag once", () => {
    const tags = ["api", 7, true, { name: "x" }, ["db"], "", undefined, "api"];
    expect(MemberTags({ monitors: [null, "db", ...tags.map((tag) => ({ tag }))] })).toEqual(["api"]);
  });

  it.each([null, undefined, {}, { monitors: "api" }, { monitors: { tag: "api" } }])("is empty for %j", (typeData) => {
    expect(MemberTags(typeData)).toEqual([]);
  });
});

describe("SplitGroupMembers", () => {
  it("keeps visible monitors, counts hidden ones and drops the rest", () => {
    const result = SplitGroupMembers({ web: ["api", "secret-a", "SECRET-A", "gone"], other: ["secret-a"] }, [
      row("api"),
      row("secret-a", "YES"),
    ]);
    expect(result.membersByTag).toEqual({ web: ["api"], other: [] });
    expect(result.hiddenCountByTag).toEqual({ web: 1, other: 1 });
  });

  it("treats a group and a member tagged like an Object property as any other", () => {
    const result = SplitGroupMembers({ constructor: ["toString"] }, []);
    expect(result.membersByTag["constructor"]).toEqual([]);
    expect(result.hiddenCountByTag["constructor"]).toBe(0);
  });
});

describe("GroupMembersForViewer", () => {
  it("sends every tag, without a query, to a viewer who can see hidden monitors", async () => {
    const getMonitors = vi.fn();
    const result = await GroupMembersForViewer({ web: ["api", "gone"] }, true, getMonitors);
    expect(result).toEqual({ membersByTag: { web: ["api", "gone"] }, hiddenCountByTag: { web: 0 } });
    expect(getMonitors).not.toHaveBeenCalled();
  });

  it("does not query for groups without members", async () => {
    const getMonitors = vi.fn();
    await GroupMembersForViewer({ web: [] }, false, getMonitors);
    expect(getMonitors).not.toHaveBeenCalled();
  });
});
