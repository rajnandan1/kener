import { json, error } from "@sveltejs/kit";
import type { APIServerRequest } from "$lib/server/types/api-server";
import { CanSeeHiddenMonitors, GetLoggedInSession } from "$lib/server/controllers/userController";
import db from "$lib/server/db/db";
import GC from "$lib/global-constants";
import { GetMonitorsParsed } from "../../controllers/monitorsController";
import { ParseDayRange } from "../dayRange";

interface DayDetailRequest {
  tag: string;
}

export default async function post(req: APIServerRequest): Promise<Response> {
  const body = req.body as DayDetailRequest;

  if (!body.tag) {
    return error(400, { message: "tag is required" });
  }

  const { start: startOfDayTodayAtTz, end: nowAtTz } = ParseDayRange(req.body);

  const canSeeHidden = await CanSeeHiddenMonitors(await GetLoggedInSession(req.cookies));
  const monitors = await GetMonitorsParsed({
    tag: body.tag,
    status: GC.ACTIVE,
    is_hidden: canSeeHidden ? undefined : GC.NO,
  });
  if (!monitors || monitors.length === 0) {
    return error(404, { message: "Monitor not found" });
  }
  const monitor = monitors[0];

  // Get raw monitoring data for the day
  const rawData = await db.getIncidentsForEventsByDateRangeMonitor(startOfDayTodayAtTz, nowAtTz, monitor.tag);

  return json({
    incidents: rawData,
  });
}
