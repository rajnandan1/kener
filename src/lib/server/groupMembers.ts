/**
 * Splits each group's member tags into the members a viewer may see and a
 * count of the hidden members. A viewer who cannot see hidden monitors gets
 * the count only, so the page never sends a hidden member's tag.
 */
export interface GroupMemberLists {
  membersByTag: Record<string, string[]>;
  hiddenCountByTag: Record<string, number>;
}

export const SplitGroupMembers = (
  membersByTag: Record<string, string[]>,
  hiddenTags: ReadonlySet<string>,
): GroupMemberLists => {
  const visible: Record<string, string[]> = {};
  const hiddenCountByTag: Record<string, number> = {};
  // MySQL matches tags without case, so a member saved as "Secret-A" is the hidden monitor "secret-a".
  const hidden = new Set([...hiddenTags].map((tag) => tag.toLowerCase()));
  for (const [groupTag, members] of Object.entries(membersByTag)) {
    visible[groupTag] = members.filter((tag) => !hidden.has(tag.toLowerCase()));
    // Always an own number: a group tagged "constructor" would otherwise read Object.prototype.
    hiddenCountByTag[groupTag] = members.length - visible[groupTag].length;
  }
  return { membersByTag: visible, hiddenCountByTag };
};
