/**
 * Decides which group members a page may send to a viewer. A viewer who cannot
 * see hidden monitors gets only the tags of monitors that exist and are not
 * hidden, plus a count of the hidden ones. Every other reference stays here.
 */
export interface GroupMemberLists {
  membersByTag: Record<string, string[]>;
  hiddenCountByTag: Record<string, number>;
}

interface MemberRow {
  tag: string;
  is_hidden: string | null;
}

/** The usable member tags of a group's type_data. The API stores it unchecked. */
export const MemberTags = (typeData: unknown): string[] => {
  const monitors = (typeData as { monitors?: unknown } | null | undefined)?.monitors;
  if (!Array.isArray(monitors)) return [];
  const tags = monitors.map((member) => (member as { tag?: unknown } | null)?.tag);
  // PostgreSQL rejects a query parameter with a zero byte, which would fail the whole page.
  const usable = (tag: unknown): tag is string => typeof tag === "string" && tag !== "" && !tag.includes("\u0000");
  return [...new Set(tags.filter(usable))];
};

/** Tags match exactly here, whatever the collation of the database that returned the rows. */
export const SplitGroupMembers = (
  membersByTag: Record<string, string[]>,
  rows: readonly MemberRow[],
): GroupMemberLists => {
  // A Map, so that a tag such as "constructor" finds no Object property.
  const isVisible = new Map(rows.map((row) => [row.tag, row.is_hidden === "NO"]));
  const visible: Record<string, string[]> = {};
  const hiddenCountByTag: Record<string, number> = {};
  for (const [groupTag, members] of Object.entries(membersByTag)) {
    visible[groupTag] = members.filter((tag) => isVisible.get(tag) === true);
    hiddenCountByTag[groupTag] = members.filter((tag) => isVisible.get(tag) === false).length;
  }
  return { membersByTag: visible, hiddenCountByTag };
};

export const GroupMembersForViewer = async (
  membersByTag: Record<string, string[]>,
  canSeeHiddenMonitors: boolean,
  getMonitors: (filter: { tags: string[]; status: string }) => Promise<MemberRow[]>,
): Promise<GroupMemberLists> => {
  if (canSeeHiddenMonitors) {
    const none = Object.fromEntries(Object.keys(membersByTag).map((groupTag) => [groupTag, 0]));
    return { membersByTag, hiddenCountByTag: none };
  }
  const tags = [...new Set(Object.values(membersByTag).flat())];
  return SplitGroupMembers(membersByTag, tags.length === 0 ? [] : await getMonitors({ tags, status: "ACTIVE" }));
};
