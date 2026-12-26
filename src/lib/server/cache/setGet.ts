import type { MonitoringData } from "../types/db.js";
import { setCache, addCache, getCache, deleteCache } from "./cache.js";
export async function SetLastMonitoringValue(tag: string, value: MonitoringData): Promise<void> {
  await setCache<MonitoringData>(tag + ":last_status", value, 86400); //set ttl to 1 day
}

export async function GetLastMonitoringValue(
  tag: string,
  fetcher?: () => Promise<MonitoringData | undefined | null> | MonitoringData | undefined | null,
): Promise<MonitoringData | null> {
  return await getCache<MonitoringData>(tag + ":last_status", fetcher, 86400);
}

// A received heartbeat has no monitorId. A kept search result has one.
type HeartbeatEntry = { timestamp: number | null; monitorId?: number };

//function to set heartbeat value in cache
export async function SetLastHeartbeat(tag: string, timestamp: number): Promise<void> {
  await setCache<{ timestamp: number }>("last_heartbeat:" + tag, { timestamp }, 45 * 86400); //set ttl to 45 days
}

// Keeps the result of the database search for 1 hour, so that a check does not search again each time.
// timestamp null: the search found no heartbeat. A heartbeat that arrived during the search stays.
// monitorId: a check that ran during a delete can write after it, and a new monitor can have the same tag.
export async function AddSearchedHeartbeat(
  tag: string,
  monitorId: number | undefined,
  timestamp: number | null,
): Promise<void> {
  await addCache<HeartbeatEntry>("last_heartbeat:" + tag, { timestamp, monitorId }, 3600);
}

//function to get heartbeat value from cache
export async function GetLastHeartbeat(tag: string): Promise<HeartbeatEntry | null> {
  return await getCache<HeartbeatEntry>("last_heartbeat:" + tag, undefined, 45 * 86400);
}

export async function DeleteMonitorCaches(tag: string): Promise<void> {
  await deleteCache(tag + ":last_status");
  await deleteCache("last_heartbeat:" + tag);
}
