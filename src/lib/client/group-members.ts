import type { MonitorRecord } from "$lib/server/types/db.js";

/**
 * Returns the unique member monitor tags configured on a GROUP monitor.
 * Only tags that exist in `availableMonitors` are returned (when provided),
 * so stale/paused/deleted group references are skipped.
 */
export function getGroupMemberTags(
  monitor: Pick<MonitorRecord, "monitor_type" | "type_data"> | undefined,
  availableMonitors?: Array<Pick<MonitorRecord, "tag">>,
): string[] {
  if (!monitor || monitor.monitor_type !== "GROUP" || !monitor.type_data) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = typeof monitor.type_data === "string" ? JSON.parse(monitor.type_data) : monitor.type_data;
  } catch {
    return [];
  }

  if (!parsed || typeof parsed !== "object") {
    return [];
  }

  const members = (parsed as { monitors?: unknown }).monitors;
  if (!Array.isArray(members)) {
    return [];
  }

  const availableSet = availableMonitors ? new Set(availableMonitors.map((m) => m.tag)) : null;
  const seen = new Set<string>();
  const result: string[] = [];

  for (const entry of members) {
    const tag =
      entry && typeof entry === "object" && typeof (entry as { tag?: unknown }).tag === "string"
        ? (entry as { tag: string }).tag
        : "";
    if (!tag.trim() || seen.has(tag)) continue;
    if (availableSet && !availableSet.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }

  return result;
}

/**
 * Returns the member monitor tags of `groupTag` that are not already in `selectedTags`.
 */
export function getUnselectedGroupMemberTags(
  groupTag: string,
  availableMonitors: Array<Pick<MonitorRecord, "tag" | "monitor_type" | "type_data">>,
  selectedTags: string[],
  groupLookupMonitors: Array<Pick<MonitorRecord, "tag" | "monitor_type" | "type_data">> = availableMonitors,
): string[] {
  const groupMonitor = groupLookupMonitors.find((m) => m.tag === groupTag);
  const memberTags = getGroupMemberTags(groupMonitor, availableMonitors);
  const selectedSet = new Set(selectedTags);
  return memberTags.filter((tag) => !selectedSet.has(tag));
}
