import { json, error } from "@sveltejs/kit";
import type { APIServerRequest } from "$lib/server/types/api-server";
import db from "$lib/server/db/db";
import { GetMinuteStartNowTimestampUTC } from "$lib/server/tool";
import type { StatusType } from "$lib/types/status";
import type { MonitorValueDisplay, TimestampStatusCount } from "$lib/server/types/db";
import { buildMonitorBarResponse, getDayStarts, parseIntParam } from "./shared";
import GC from "$lib/global-constants";

const DEFAULT_DAYS = 90;
const MAX_DAYS = 90;

export interface BarData {
  status: StatusType;
  timestamp: number;
}

export interface MonitorBarResponse {
  name: string;
  description: string;
  image: string | null;
  /** The monitor's Service URL, only when it is an http or https URL, without a user name or password. */
  externalUrl?: string | null;
  currentStatus: StatusType;
  uptime: string;
  avgLatency: string;
  uptimeData: TimestampStatusCount[];
  fromTimeStamp: number;
  toTimeStamp: number;
  maxLatency: string;
  minLatency: string;
  /** The value of the latest check; empty when it has no reading. */
  currentLatency: string;
  monitorType?: string;
  display?: MonitorValueDisplay | null;
  sslExpiresAt?: number | null;
  sslTrusted?: boolean | null;
  issuerCn?: string | null;
  issuerO?: string | null;
}

/**
 * GET /dashboard-apis/monitor-bar?tag=xxx&days=90&endOfDayTodayAtTz=xxx&timezone=America/New_York
 * Returns monitor info, uptime data, and calculated uptime/avgLatency for the specified days
 */

export default async function get(req: APIServerRequest): Promise<Response> {
  const tag = req.query.get("tag");
  const daysStr = req.query.get("days");
  // const numberOfDaysReceived
  const days = Math.min(MAX_DAYS, Math.max(1, parseIntParam(daysStr, DEFAULT_DAYS)));
  const endOfDayTodayAtTzStr = req.query.get("endOfDayTodayAtTz");
  const endOfDayTodayAtTz = parseIntParam(endOfDayTodayAtTzStr, GetMinuteStartNowTimestampUTC());
  if (!tag) {
    return error(400, { message: "tag query parameter is required" });
  }

  const monitors = await db.getMonitors({ tag, status: GC.ACTIVE, is_hidden: GC.NO });
  const monitor = monitors[0];
  if (!monitor) {
    return error(404, { message: "Monitor not found" });
  }
  const dayStarts = getDayStarts(days, endOfDayTodayAtTz, req.query.get("timezone"));
  const response = await buildMonitorBarResponse(monitor, dayStarts);

  return json(response);
}
