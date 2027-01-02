import { json, type RequestEvent, type RequestHandler } from "@sveltejs/kit";
import db from "$lib/server/db/db";
import { DeleteMaintenanceUpdate, UpdateMaintenanceUpdate } from "$lib/server/controllers/maintenanceController";
import { parseId } from "$lib/server/tool";
import type {
  DeleteMaintenanceUpdateResponse,
  GetMaintenanceUpdateResponse,
  UpdateMaintenanceUpdateResponse,
} from "$lib/types/api";
import { findEvent, formatUpdate, notFound, readMessage } from "../shared";

/** The event and the update in the URL, or a 404 when one of them does not belong to its parent. */
async function findUpdate(request: RequestEvent) {
  const event = await findEvent(request);
  if (event instanceof Response) return event;
  const id = parseId(request.params.update_id!);
  const update = id === undefined ? undefined : await db.getMaintenanceUpdate(event.id, id);
  return update
    ? { event, update }
    : notFound(`Update with id '${request.params.update_id}' not found for event '${event.id}'`);
}

export const GET: RequestHandler = async (request) => {
  const found = await findUpdate(request);
  if (found instanceof Response) return found;

  const response: GetMaintenanceUpdateResponse = { update: formatUpdate(found.event, found.update) };
  return json(response);
};

export const PATCH: RequestHandler = async (request) => {
  const found = await findUpdate(request);
  if (found instanceof Response) return found;
  const { event, update } = found;

  const message = await readMessage(
    request.request,
    "PATCH /api/v4/maintenances/{maintenance_id}/events/{event_id}/updates/{update_id}",
  );
  if (message instanceof Response) return message;

  await UpdateMaintenanceUpdate(event.id, update.id, message);
  const updated = await db.getMaintenanceUpdate(event.id, update.id);
  if (!updated) {
    return json({ error: { code: "INTERNAL_ERROR", message: "Failed to update the update" } }, { status: 500 });
  }

  const response: UpdateMaintenanceUpdateResponse = { update: formatUpdate(event, updated) };
  return json(response);
};

export const DELETE: RequestHandler = async (request) => {
  const found = await findUpdate(request);
  if (found instanceof Response) return found;

  await DeleteMaintenanceUpdate(found.event.id, found.update.id);
  const response: DeleteMaintenanceUpdateResponse = {
    message: `Update with id '${found.update.id}' deleted successfully`,
  };
  return json(response);
};
