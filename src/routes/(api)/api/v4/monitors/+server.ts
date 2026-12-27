import { json, type RequestHandler } from "@sveltejs/kit";
import db from "$lib/server/db/db";
import { SqlDbTypeError } from "$lib/server/db/repositories/monitors";
import { StoredSecretError } from "$lib/server/storedSecrets";
import type {
  GetMonitorsListResponse,
  MonitorResponse,
  CreateMonitorRequest,
  CreateMonitorResponse,
  BadRequestResponse,
} from "$lib/types/api";
import type { MonitorRecord } from "$lib/server/types/db";
import {
  CreateUpdateMonitor,
  GetMonitorsParsed,
  MaskMonitorSecrets,
  ValidateTypeDataProxy,
  WithValidHeartbeatSecret,
} from "$lib/server/controllers/monitorsController";
import { readRequestBody } from "$lib/server/requestBody";

export const GET: RequestHandler = async ({ url }) => {
  const status = url.searchParams.get("status") || undefined;
  const category_name = url.searchParams.get("category_name") || undefined;
  const monitor_type = url.searchParams.get("monitor_type") || undefined;
  const is_hidden = url.searchParams.get("is_hidden") || undefined;

  const rawMonitors = await GetMonitorsParsed({
    status,
    category_name,
    monitor_type,
    is_hidden,
  });

  const response: GetMonitorsListResponse = {
    monitors: rawMonitors.map(MaskMonitorSecrets),
  };

  return json(response);
};

export const POST: RequestHandler = async ({ request }) => {
  const body = await readRequestBody<CreateMonitorRequest>(request, "POST /api/v4/monitors");
  if (body instanceof Response) return body;

  // Validate required fields
  if (body.tag.trim().length === 0) {
    const errorResponse: BadRequestResponse = {
      error: {
        code: "BAD_REQUEST",
        message: "Tag is required and must be a non-empty string",
      },
    };
    return json(errorResponse, { status: 400 });
  }

  // Validate tag is URL-friendly: lowercase alphanumeric, hyphens, underscores
  const tagTrimmed = body.tag.trim();
  const validTagRegex = tagTrimmed.length === 1 ? /^[a-z0-9]$/ : /^[a-z0-9][a-z0-9_-]*[a-z0-9]$/;
  if (!validTagRegex.test(tagTrimmed)) {
    const errorResponse: BadRequestResponse = {
      error: {
        code: "BAD_REQUEST",
        message:
          "Tag must be URL-friendly: only lowercase letters, numbers, hyphens, and underscores. Must start and end with a letter or number.",
      },
    };
    return json(errorResponse, { status: 400 });
  }

  if (body.name.trim().length === 0) {
    const errorResponse: BadRequestResponse = {
      error: {
        code: "BAD_REQUEST",
        message: "Name is required and must be a non-empty string",
      },
    };
    return json(errorResponse, { status: 400 });
  }

  // Check if monitor with this tag already exists
  const existingMonitor = await db.getMonitorByTag(body.tag);
  if (existingMonitor) {
    const errorResponse: BadRequestResponse = {
      error: {
        code: "BAD_REQUEST",
        message: `Monitor with tag '${body.tag}' already exists`,
      },
    };
    return json(errorResponse, { status: 400 });
  }

  // Validate confirmation_threshold
  let confirmationThreshold = 1;
  if (body.confirmation_threshold !== undefined && body.confirmation_threshold !== null) {
    const ct = body.confirmation_threshold;
    if (ct < 1 || ct > 60) {
      const errorResponse: BadRequestResponse = {
        error: { code: "BAD_REQUEST", message: "confirmation_threshold must be an integer between 1 and 60" },
      };
      return json(errorResponse, { status: 400 });
    }
    confirmationThreshold = ct;
  }

  // Prepare monitor data for insertion
  const monitorData = {
    tag: body.tag.trim(),
    name: body.name.trim(),
    description: body.description ?? null,
    image: body.image ?? null,
    cron: body.cron ?? null,
    default_status: body.default_status ?? "UP",
    status: body.status ?? "ACTIVE",
    category_name: body.category_name ?? null,
    monitor_type: body.monitor_type ?? "API",
    type_data: body.type_data ? JSON.stringify(body.type_data) : null,
    include_degraded_in_downtime: body.include_degraded_in_downtime ?? "NO",
    is_hidden: body.is_hidden ?? "NO",
    confirmation_threshold: confirmationThreshold,
    monitor_settings_json: body.monitor_settings_json ? JSON.stringify(body.monitor_settings_json) : null,
    external_url: body.external_url ?? null,
  };

  let monitorToInsert: typeof monitorData;
  try {
    ValidateTypeDataProxy(monitorData);
    monitorToInsert = WithValidHeartbeatSecret(monitorData);
  } catch (e) {
    const errorResponse: BadRequestResponse = {
      error: { code: "BAD_REQUEST", message: (e as Error).message },
    };
    return json(errorResponse, { status: 400 });
  }

  try {
    await CreateUpdateMonitor(monitorToInsert);
  } catch (e) {
    if (!(e instanceof StoredSecretError || e instanceof SqlDbTypeError)) throw e;
    const errorResponse: BadRequestResponse = { error: { code: "BAD_REQUEST", message: e.message } };
    return json(errorResponse, { status: 400 });
  }

  // Fetch the created monitor
  const createdMonitor = await GetMonitorsParsed({ tag: body.tag }).then((monitors) =>
    monitors.length > 0 ? monitors[0] : null,
  );

  if (!createdMonitor) {
    const errorResponse: BadRequestResponse = {
      error: {
        code: "INTERNAL_ERROR",
        message: "Failed to create monitor",
      },
    };
    return json(errorResponse, { status: 500 });
  }

  const response: CreateMonitorResponse = {
    monitor: createdMonitor,
  };

  return json(response, { status: 201 });
};
