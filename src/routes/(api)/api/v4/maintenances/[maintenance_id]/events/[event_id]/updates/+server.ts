import { json, type RequestHandler } from "@sveltejs/kit";
import db from "$lib/server/db/db";
import { AddMaintenanceUpdate } from "$lib/server/controllers/maintenanceController";
import type { CreateMaintenanceUpdateResponse, GetMaintenanceUpdatesListResponse } from "$lib/types/api";
import { findEvent, formatUpdate, readMessage } from "./shared";

export const GET: RequestHandler = async (request) => {
  const event = await findEvent(request);
  if (event instanceof Response) return event;

  const updates = await db.getMaintenanceUpdatesByEventIds([event.id]);
  const response: GetMaintenanceUpdatesListResponse = { updates: updates.map((update) => formatUpdate(event, update)) };
  return json(response);
};

export const POST: RequestHandler = async (request) => {
  const event = await findEvent(request);
  if (event instanceof Response) return event;

  const message = await readMessage(
    request.request,
    "POST /api/v4/maintenances/{maintenance_id}/events/{event_id}/updates",
  );
  if (message instanceof Response) return message;

  const update = await AddMaintenanceUpdate(event.id, message);
  const response: CreateMaintenanceUpdateResponse = { update: formatUpdate(event, update) };
  return json(response, { status: 201 });
};
