import { randomUUID } from "node:crypto";
import type { MonitoringData, TimestampStatusCountByMonitor } from "../types/db.js";
import { GetNowTimestampUTC } from "../tool.js";
import { setCache, getCache, deleteCache } from "./cache.js";

const DAY = 86400;
export const PAST_COUNTS_DAYS = 90;
const PAST_COUNTS_TTL = DAY;
const PAST_COUNTS_VERSION_KEY = "past_day_counts_version";

export async function SetLastMonitoringValue(tag: string, value: MonitoringData): Promise<void> {
  await setCache<MonitoringData>(tag + ":last_status", value, 86400); //set ttl to 1 day
}

export async function GetLastMonitoringValue(
  tag: string,
  fetcher?: () => Promise<MonitoringData | undefined | null> | MonitoringData | undefined | null,
): Promise<MonitoringData | null> {
  return await getCache<MonitoringData>(tag + ":last_status", fetcher, 86400);
}

//function to set heartbeat value in cache
export async function SetLastHeartbeat(tag: string, timestamp: number): Promise<void> {
  await setCache<{ timestamp: number }>("last_heartbeat:" + tag, { timestamp }, 45 * 86400); //set ttl to 45 days
}

//function to get heartbeat value from cache
export async function GetLastHeartbeat(tag: string): Promise<{ timestamp: number } | null> {
  return await getCache<{ timestamp: number }>("last_heartbeat:" + tag, undefined, 45 * 86400);
}

export async function DeleteMonitorCaches(tag: string): Promise<void> {
  await deleteCache(tag + ":last_status");
  await deleteCache("last_heartbeat:" + tag);
}

/**
 * Daily status counts per monitor for days that ended at least 24 hours ago.
 * `count` runs for the monitors that have no stored counts.
 */
export async function GetPastDayCounts(
  tags: string[],
  endOfToday: number,
  count: (missingTags: string[]) => Promise<TimestampStatusCountByMonitor[]>,
): Promise<TimestampStatusCountByMonitor[]> {
  const version = await getCache<string>(PAST_COUNTS_VERSION_KEY);
  const keyOf = (tag: string) => `past_day_counts:${version}:${endOfToday}:${tag}`;

  const stored = await Promise.all(tags.map((tag) => getCache<TimestampStatusCountByMonitor[]>(keyOf(tag))));
  const missingTags = tags.filter((_, i) => !stored[i]);
  if (missingTags.length === 0) return stored.flatMap((rows) => rows ?? []);

  const counted = await count(missingTags);
  const fresh = missingTags.map((tag) => counted.filter((row) => row.monitor_tag === tag));
  await Promise.all(
    fresh.map((rows, i) => (rows.length > 0 ? setCache(keyOf(missingTags[i]), rows, PAST_COUNTS_TTL) : undefined)),
  );
  return [...stored.flatMap((rows) => rows ?? []), ...fresh.flat()];
}

/**
 * Call after a write to monitoring_data commits. Drops the stored past counts when the write
 * reached rows that they can include. The version outlives every entry stored under an older one.
 */
export async function ForgetPastDayCounts(oldestChangedTimestamp: number = 0): Promise<void> {
  if (oldestChangedTimestamp > GetNowTimestampUTC() - 23 * 3600) return;
  await setCache(PAST_COUNTS_VERSION_KEY, randomUUID(), 2 * PAST_COUNTS_TTL);
}
