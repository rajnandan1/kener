import GC from "../../global-constants.js";
import { GetNowTimestampUTCInMs } from "../tool.js";
import { AddSearchedHeartbeat, GetLastHeartbeat as GetLastHeartbeatFromCache } from "../cache/setGet.js";
import type { HeartbeatMonitor, MonitoringResult } from "../types/monitor.js";
import { GetLastHeartbeat as GetLastHeartbeatFromDb } from "../controllers/monitorsController.js";

function toMs(ts: number): number {
  // Cache historically stored ms, DB stores seconds.
  return ts >= 1_000_000_000_000 ? ts : ts * 1000;
}

class HeartbeatCall {
  monitor: HeartbeatMonitor;

  constructor(monitor: HeartbeatMonitor) {
    this.monitor = monitor;
  }

  async execute(): Promise<MonitoringResult> {
    const nowMs = GetNowTimestampUTCInMs();

    let cached = await GetLastHeartbeatFromCache(this.monitor.tag);
    // A search result of a deleted monitor with the same tag does not count.
    if (cached?.monitorId !== undefined && cached.monitorId !== this.monitor.id) cached = null;
    let timestamp = cached?.timestamp ?? null;

    // No entry: search the database. An entry with timestamp null says that a search found no heartbeat.
    if (!cached) {
      timestamp = (await GetLastHeartbeatFromDb(this.monitor.tag))?.timestamp ?? null;
      // Not awaited: the check has its result, and a Redis that does not answer must not hold it.
      void AddSearchedHeartbeat(this.monitor.tag, this.monitor.id, timestamp).catch((e) =>
        console.error("Error caching the last heartbeat:", e),
      );
    }
    const lastHeartbeatMs = timestamp != null ? toMs(timestamp) : null;

    if (lastHeartbeatMs == null) {
      return {
        status: GC.NO_DATA,
        latency: 0,
        type: GC.REALTIME,
        error_message: "No heartbeat received yet",
      };
    }

    const diffInMs = Math.max(0, nowMs - lastHeartbeatMs);

    const downMinutes = Number(this.monitor.type_data?.downRemainingMinutes ?? 10);
    const degradedMinutes = Number(this.monitor.type_data?.degradedRemainingMinutes ?? 5);
    const downThresholdMs = (Number.isFinite(downMinutes) ? downMinutes : 10) * 60 * 1000;
    const degradedThresholdMs = (Number.isFinite(degradedMinutes) ? degradedMinutes : 5) * 60 * 1000;

    if (diffInMs > downThresholdMs) {
      return {
        status: GC.DOWN,
        latency: diffInMs,
        type: GC.REALTIME,
        error_message: `No heartbeat received in the last ${downMinutes} minutes`,
      };
    }

    if (this.monitor.type_data?.disableDegraded !== true && diffInMs > degradedThresholdMs) {
      return {
        status: GC.DEGRADED,
        latency: diffInMs,
        type: GC.REALTIME,
        error_message: `No heartbeat received in the last ${degradedMinutes} minutes`,
      };
    }

    return {
      status: GC.UP,
      latency: diffInMs,
      type: GC.REALTIME,
    };
  }
}

export default HeartbeatCall;
