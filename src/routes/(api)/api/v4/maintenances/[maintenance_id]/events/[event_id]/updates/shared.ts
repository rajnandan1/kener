import { json, type RequestEvent } from "@sveltejs/kit";
import db from "$lib/server/db/db";
import { readRequestBody } from "$lib/server/requestBody";
import { parseDbTimestamp, parseId } from "$lib/server/tool";
import type { MaintenanceEventRecord, MaintenanceUpdateRecord } from "$lib/server/types/db";
import type {
  BadRequestResponse,
  CreateMaintenanceUpdateRequest,
  MaintenanceUpdateResponse,
  NotFoundResponse,
} from "$lib/types/api";

export function notFound(message: string): Response {
  const body: NotFoundResponse = { error: { code: "NOT_FOUND", message } };
  return json(body, { status: 404 });
}

/** The event in the URL, or a 404 when it does not belong to the maintenance in the URL. */
export async function findEvent({ locals, params }: RequestEvent): Promise<MaintenanceEventRecord | Response> {
  // Maintenance is validated by middleware and available in locals
  const maintenance = locals.maintenance!;
  const id = parseId(params.event_id!);
  const event = id === undefined ? undefined : await db.getMaintenanceEventById(id);
  return event?.maintenance_id === maintenance.id
    ? event
    : notFound(`Event with id '${params.event_id}' not found for this maintenance`);
}

/** The message in the request body, or a 400. */
export async function readMessage(request: Request, operation: string): Promise<string | Response> {
  const body = await readRequestBody<CreateMaintenanceUpdateRequest>(request, operation);
  if (body instanceof Response) return body;
  if (body.message.trim().length > 0) return body.message;
  const errorResponse: BadRequestResponse = {
    error: { code: "BAD_REQUEST", message: "message is required and must be a non-empty string" },
  };
  return json(errorResponse, { status: 400 });
}

export function formatUpdate(
  event: Pick<MaintenanceEventRecord, "maintenance_id">,
  update: MaintenanceUpdateRecord,
): MaintenanceUpdateResponse {
  return {
    id: update.id,
    maintenance_id: event.maintenance_id,
    event_id: update.event_id,
    message: update.message,
    timestamp: update.posted_at,
    created_at: parseDbTimestamp(update.created_at).toISOString(),
    updated_at: parseDbTimestamp(update.updated_at).toISOString(),
  };
}
