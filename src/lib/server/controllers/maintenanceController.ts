import db from "../db/db.js";
import { addDays, formatDistanceStrict } from "date-fns";
import { getOccurrences, isValidTimezone } from "../../maintenanceOccurrences.js";
import type {
  MaintenanceRecord,
  MaintenanceRecordInsert,
  MaintenanceEventRecord,
  MaintenanceEventRecordInsert,
  MaintenanceEventRecordDetailed,
  MaintenanceMonitorRecord,
  MaintenanceUpdateRecord,
  MaintenanceFilter,
  MaintenanceEventFilter,
} from "../types/db.js";
import { GetMinuteStartNowTimestampUTC, GetNowTimestampUTC } from "../tool.js";
import {
  maintenanceDetailsToVariables,
  maintenanceFormatOptions,
  maintenanceToVariables,
  siteDataToVariables,
  type MaintenanceFormatOptions,
} from "../notification/notification_utils.js";
import { GetAllSiteData } from "./controller.js";
import subscriberQueue from "../queues/subscriberQueue.js";
import GC from "../../global-constants";
import seedSiteData from "../db/seedSiteData.js";

// ============ Input Interfaces ============

export interface MonitorWithStatusInput {
  monitor_tag: string;
  monitor_impact: "UP" | "DOWN" | "DEGRADED" | "MAINTENANCE";
}

export interface CreateMaintenanceInput {
  title: string;
  description?: string | null;
  start_date_time: number; // Unix timestamp - when the first occurrence starts
  rrule: string; // iCalendar RRULE string (e.g., FREQ=WEEKLY;BYDAY=SU or FREQ=MINUTELY;COUNT=1)
  timezone?: string | null; // IANA time zone the rrule repeats in; empty repeats in UTC
  duration_seconds: number; // Duration of each maintenance window in seconds
  // Monitors with their status during maintenance
  monitors?: MonitorWithStatusInput[];
  is_global?: string;
}

export interface UpdateMaintenanceInput {
  title?: string;
  description?: string | null;
  start_date_time?: number;
  rrule?: string;
  timezone?: string | null;
  duration_seconds?: number;
  status?: "ACTIVE" | "INACTIVE";
  monitors?: MonitorWithStatusInput[];
  is_global?: string;
}

export interface CreateMaintenanceEventInput {
  maintenance_id: number;
  start_date_time: number;
  end_date_time: number;
}

export interface MaintenanceMonitorWithStatus {
  monitor_tag: string;
  monitor_impact: "UP" | "DOWN" | "DEGRADED" | "MAINTENANCE";
}

export interface MaintenanceWithMonitors extends MaintenanceRecord {
  monitors?: MaintenanceMonitorWithStatus[];
}

export interface MaintenanceWithEvents extends MaintenanceWithMonitors {
  events?: MaintenanceEventRecord[];
  upcoming_event?: MaintenanceEventRecord | null;
}

// ============ Helper to determine event status ============

/**
 * Determine the initial status of a maintenance event based on current time
 * - COMPLETED: now >= end_date_time
 * - ONGOING: now >= start_date_time && now < end_date_time
 * - READY: start_date_time - now <= 60 minutes
 * - SCHEDULED: start_date_time - now > 60 minutes
 */
export function determineEventStatus(
  eventStartTimestamp: number,
  eventEndTimestamp: number,
  reminderBufferSeconds: number = 3600,
): "SCHEDULED" | "READY" | "ONGOING" | "COMPLETED" | "CANCELLED" {
  const nowTimestamp = Math.floor(Date.now() / 1000);

  if (nowTimestamp >= eventEndTimestamp) {
    return "COMPLETED";
  }
  if (nowTimestamp >= eventStartTimestamp) {
    return "ONGOING";
  }
  if (eventStartTimestamp - nowTimestamp <= reminderBufferSeconds) {
    return "READY";
  }
  return "SCHEDULED";
}

// ============ Helper to create a maintenance event with notification ============

// Subscribers hear only of maintenances a status page shows: global, or with a monitor that is not hidden.
const getMaintenanceForSubscribers = async (maintenance_id: number) => {
  const [maintenance, monitors] = await Promise.all([
    db.getMaintenanceById(maintenance_id),
    db.getMonitorsByMaintenanceId(maintenance_id),
  ]);
  return maintenance && (maintenance.is_global === "YES" || monitors.length > 0) ? { maintenance, monitors } : null;
};

const formatMonitorNames = (monitors: Array<{ monitor_name: string; monitor_impact: string }>): string =>
  monitors.map((m) => `${m.monitor_name}(${m.monitor_impact})`).join(", ");

const pushMaintenanceStatusChange = async (
  event: MaintenanceEventRecordDetailed,
  statusMessage: string,
  updateIdSuffix: string,
  subjectPrefix: string,
  siteUrl: string,
  format: MaintenanceFormatOptions = {},
): Promise<void> => {
  const visible = await getMaintenanceForSubscribers(event.maintenance_id);
  if (!visible) return;
  const monitorNames = formatMonitorNames(visible.monitors);
  await subscriberQueue.push(
    maintenanceToVariables(event, monitorNames, statusMessage, updateIdSuffix, subjectPrefix, siteUrl, format),
  );
};

export const CreateMaintenanceEventWithNotification = async (
  maintenance_id: number,
  start_date_time: number,
  end_date_time: number,
  title: string,
  description: string | null,
  moveEventId?: number,
): Promise<MaintenanceEventRecord> => {
  const siteData = await GetAllSiteData();
  const notificationSettings =
    siteData.globalMaintenanceNotificationSettings || seedSiteData.globalMaintenanceNotificationSettings;
  const reminderBufferSeconds = notificationSettings.reminder_buffer_hours * 3600;

  const fields = {
    maintenance_id,
    start_date_time,
    end_date_time,
    status: determineEventStatus(start_date_time, end_date_time, reminderBufferSeconds),
  };
  if (moveEventId) await db.updateMaintenanceEvent(moveEventId, fields);
  // The event can be deleted before it moves
  const moved = moveEventId ? await db.getMaintenanceEventById(moveEventId) : undefined;
  const event = moved ?? (await db.createMaintenanceEvent(fields));

  try {
    if (notificationSettings.event_types.created) {
      const siteVars = siteDataToVariables(siteData);
      const siteUrl = siteVars.site_url;
      const eventDetailed: MaintenanceEventRecordDetailed = {
        id: event.id,
        maintenance_id,
        start_date_time,
        end_date_time,
        status: event.status as MaintenanceEventRecordDetailed["status"],
        created_at: new Date(),
        updated_at: new Date(),
        title,
        description,
      };
      await pushMaintenanceStatusChange(
        eventDetailed,
        "**has been created**",
        "created",
        "Maintenance Created",
        siteUrl,
        maintenanceFormatOptions(siteData),
      );
    }
  } catch (err) {
    console.error(`Error sending created notification for maintenance event ${event.id}:`, err);
  }

  return event;
};

// ============ Helper to generate upcoming events from RRULE ============

/**
 * Create the next maintenance event from the RRULE, or the event of a one-time maintenance
 */
export const GenerateMaintenanceEvents = async (maintenance: MaintenanceRecord): Promise<MaintenanceEventRecord[]> => {
  const createdEvents: MaintenanceEventRecord[] = [];
  const dtstart = new Date(maintenance.start_date_time * 1000);
  const now = new Date();

  try {
    const next = getOccurrences(maintenance, now, { limit: 1 });
    const isRecentOneTime = dtstart >= addDays(now, -1);
    const occurrences = !isOneTimeRrule(maintenance.rrule) ? next : isRecentOneTime ? [dtstart] : [];

    // Create events for each occurrence
    for (const occurrence of occurrences) {
      const eventStart = Math.floor(occurrence.getTime() / 1000);
      const eventEnd = eventStart + maintenance.duration_seconds;

      // Check if event already exists for this time
      const existing = await db.getMaintenanceEventsByMaintenanceId(maintenance.id);
      const alreadyExists = existing.some((e) => e.start_date_time === eventStart);

      if (!alreadyExists) {
        const event = await CreateMaintenanceEventWithNotification(
          maintenance.id,
          eventStart,
          eventEnd,
          maintenance.title,
          maintenance.description || null,
        );
        createdEvents.push(event);
      }
    }
  } catch (err) {
    console.error("Error generating maintenance events:", err);
  }

  return createdEvents;
};

// ============ Maintenance CRUD ============

const parseTimezone = (timezone: string | null | undefined): string | null => {
  const zone = timezone?.trim() || null;
  if (zone && !isValidTimezone(zone)) {
    throw new Error(`timezone '${zone}' is not a known IANA time zone`);
  }
  return zone;
};

const assertMaintenanceFields = (data: CreateMaintenanceInput): void => {
  if (!data.title) {
    throw new Error("Title is required");
  }
  if (!data.start_date_time) {
    throw new Error("Start date/time is required");
  }
  if (!data.rrule) {
    throw new Error("RRULE is required");
  }
  if (!data.duration_seconds || data.duration_seconds <= 0) {
    throw new Error("Duration must be greater than 0");
  }
};

export const CreateMaintenance = async (data: CreateMaintenanceInput): Promise<{ maintenance_id: number }> => {
  assertMaintenanceFields(data);
  const timezone = parseTimezone(data.timezone);

  // Create the maintenance record
  const maintenance = await db.createMaintenance({
    title: data.title,
    description: data.description || null,
    start_date_time: data.start_date_time,
    rrule: data.rrule,
    timezone,
    duration_seconds: data.duration_seconds,
    status: "ACTIVE",
    is_global: data.is_global || "YES",
  });

  // Add monitors with their status to the maintenance if provided
  if (data.monitors && data.monitors.length > 0) {
    await db.addMonitorsToMaintenanceWithStatus(maintenance.id, data.monitors);
  }

  // Generate initial events
  await GenerateMaintenanceEvents(maintenance);

  return {
    maintenance_id: maintenance.id,
  };
};

export const GetMaintenanceById = async (id: number): Promise<MaintenanceRecord | undefined> => {
  return await db.getMaintenanceById(id);
};

export const GetMaintenanceWithMonitors = async (id: number): Promise<MaintenanceWithMonitors | null> => {
  const maintenance = await db.getMaintenanceById(id);
  if (!maintenance) return null;

  const monitorRecords = await db.getMaintenanceMonitors(id);

  return {
    ...maintenance,
    monitors: monitorRecords.map((m) => ({ monitor_tag: m.monitor_tag, monitor_impact: m.monitor_impact })),
  };
};

export const GetMaintenanceWithEvents = async (
  id: number,
  pastLimit: number = 5,
  daysInPast: number = 7,
): Promise<MaintenanceWithEvents | null> => {
  const maintenance = await db.getMaintenanceById(id);
  if (!maintenance) return null;

  const now = Math.floor(Date.now() / 1000);
  const events = await db.getMaintenanceEventsByMaintenanceIdWithLimits(id, now, pastLimit, daysInPast);
  // The limits leave out an event that is far away, and it can be the only one
  const nearest = await db.getNearestMaintenanceEvent(id, now);
  if (nearest && !events.some((event) => event.id === nearest.id)) {
    events.push(nearest);
    events.sort((a, b) => a.start_date_time - b.start_date_time);
  }
  const monitorRecords = await db.getMaintenanceMonitors(id);

  // Find the next upcoming or current event (events are sorted by start_date_time asc)
  // Find the first event that hasn't ended yet (ongoing or future)
  const upcomingEvent = events.find((e) => e.end_date_time > now);

  return {
    ...maintenance,
    monitors: monitorRecords.map((m) => ({
      monitor_tag: m.monitor_tag,
      monitor_impact: m.monitor_impact,
    })),
    events,
    upcoming_event: upcomingEvent || null,
  };
};

export const GetMaintenancesDashboard = async (data: {
  page: number;
  limit: number;
  filter?: { status?: string };
}): Promise<{ maintenances: MaintenanceWithEvents[]; total: number }> => {
  const filter: MaintenanceFilter = {};
  if (data.filter?.status && data.filter.status !== "ALL") {
    filter.status = data.filter.status as "ACTIVE" | "INACTIVE";
  }

  const maintenances = await db.getMaintenancesPaginated(data.page, data.limit, filter);
  const totalResult = await db.getMaintenancesCount(filter);
  const total = totalResult ? Number(totalResult.count) : 0;

  // Enrich with events and monitors
  const enriched: MaintenanceWithEvents[] = [];
  for (const m of maintenances) {
    const events = await db.getMaintenanceEventsByMaintenanceId(m.id);
    const monitorRecords = await db.getMaintenanceMonitors(m.id);
    const now = Math.floor(Date.now() / 1000);
    // Find the first event that hasn't ended yet (ongoing or future)
    const upcomingEvent = events.find((e) => e.end_date_time > now);
    enriched.push({
      ...m,
      monitors: monitorRecords.map((mr) => ({
        monitor_tag: mr.monitor_tag,
        monitor_impact: mr.monitor_impact,
      })),
      events,
      upcoming_event: upcomingEvent || null,
    });
  }

  return { maintenances: enriched, total };
};

const differs = (next: unknown, current: unknown): boolean => next !== undefined && next !== current;

// A timezone moves the occurrences of a recurring maintenance only: a one-time event keeps its instant
const isScheduleChange = (existing: MaintenanceRecord, update: UpdateMaintenanceInput, isOneTime: boolean): boolean =>
  differs(update.start_date_time, existing.start_date_time) ||
  differs(update.rrule, existing.rrule) ||
  differs(update.duration_seconds, existing.duration_seconds) ||
  (!isOneTime && differs(update.timezone, existing.timezone));

// A recurring schedule replaces its events that have not started. A one-time schedule moves its event, which keeps its
// ID, so its page address and its updates stay. All other events stay as they are.
const replaceUpcomingEvents = async (maintenance: MaintenanceRecord, previous: MaintenanceRecord): Promise<void> => {
  const now = GetNowTimestampUTC();
  const start = maintenance.start_date_time;
  const end = start + maintenance.duration_seconds;
  const isOneTime = isOneTimeRrule(maintenance.rrule);
  const events = await db.getMaintenanceEventsByMaintenanceId(maintenance.id);
  const open = events.filter((event) => event.status !== "COMPLETED" && event.status !== "CANCELLED");
  const notStarted = open.filter((event) => event.status !== "ONGOING" && event.start_date_time > now);
  // Of two events at one time, the newest is the one that the current schedule created
  const at = (time: number, list: MaintenanceEventRecord[]) => list.findLast((event) => event.start_date_time === time);
  const inNewWindow = () =>
    open.find((event) => event.start_date_time < end && event.end_date_time > Math.max(start, now));

  let moved: MaintenanceEventRecord | undefined;
  if (isOneTime && isOneTimeRrule(previous.rrule)) {
    moved = at(previous.start_date_time, open) ?? at(start, notStarted);
    if (!moved && !at(previous.start_date_time, events)) {
      // The API changed the start of the event on its own
      moved = notStarted[0] ?? inNewWindow();
    }
  } else {
    if (isOneTime) {
      // When the new window is in progress, an event in it is the same work.
      moved = at(start, open) ?? (start <= now && end > now ? inNewWindow() : undefined);
    }
    for (const event of notStarted) {
      if (event !== moved) await db.deleteMaintenanceEvent(event.id);
    }
  }
  if (!moved) {
    await GenerateMaintenanceEvents(maintenance);
    return;
  }
  await CreateMaintenanceEventWithNotification(
    maintenance.id,
    start,
    end,
    maintenance.title,
    maintenance.description || null,
    moved.id,
  );
};

export const UpdateMaintenance = async (id: number, data: UpdateMaintenanceInput): Promise<number> => {
  const existing = await db.getMaintenanceById(id);
  if (!existing) {
    throw new Error(`Maintenance with id ${id} does not exist`);
  }

  // Extract monitors separately as it's not part of the record
  const { monitors, ...updateData } = data;
  if (data.timezone !== undefined) {
    updateData.timezone = parseTimezone(data.timezone);
  }

  const isOneTime = isOneTimeRrule(data.rrule ?? existing.rrule);
  const scheduleChanged = isScheduleChange(existing, updateData, isOneTime);

  // Update the maintenance record
  const result = await db.updateMaintenance(id, updateData);

  // Update monitors if provided
  if (monitors !== undefined) {
    await db.removeAllMonitorsFromMaintenance(id);
    if (monitors.length > 0) {
      await db.addMonitorsToMaintenanceWithStatus(id, monitors);
    }
  }

  const updated = await db.getMaintenanceById(id);
  if (scheduleChanged && updated) {
    await replaceUpcomingEvents(updated, existing);
  }

  return result;
};

export const DeleteMaintenance = async (id: number): Promise<number> => {
  const existing = await db.getMaintenanceById(id);
  if (!existing) {
    throw new Error(`Maintenance with id ${id} does not exist`);
  }

  return await db.deleteMaintenance(id);
};

// ============ Maintenance Events CRUD ============

export const CreateMaintenanceEvent = async (data: CreateMaintenanceEventInput): Promise<MaintenanceEventRecord> => {
  // Validate maintenance exists
  const maintenance = await db.getMaintenanceById(data.maintenance_id);
  if (!maintenance) {
    throw new Error(`Maintenance with id ${data.maintenance_id} does not exist`);
  }

  // Validate times
  if (data.end_date_time <= data.start_date_time) {
    throw new Error("End date/time must be after start date/time");
  }

  const siteData = await GetAllSiteData();
  const notificationSettings =
    siteData.globalMaintenanceNotificationSettings || seedSiteData.globalMaintenanceNotificationSettings;
  const reminderBufferSeconds = notificationSettings.reminder_buffer_hours * 3600;

  const event = await db.createMaintenanceEvent({
    maintenance_id: data.maintenance_id,
    start_date_time: data.start_date_time,
    end_date_time: data.end_date_time,
    status: determineEventStatus(data.start_date_time, data.end_date_time, reminderBufferSeconds),
  });

  return event;
};

export const GetMaintenanceEventById = async (id: number): Promise<MaintenanceEventRecord | null> => {
  const event = await db.getMaintenanceEventById(id);
  if (!event) return null;
  return event;
};

export const GetMaintenanceEventsByMaintenanceId = async (
  maintenance_id: number,
): Promise<MaintenanceEventRecord[]> => {
  return await db.getMaintenanceEventsByMaintenanceId(maintenance_id);
};

export const UpdateMaintenanceEvent = async (
  id: number,
  data: Partial<MaintenanceEventRecordInsert>,
): Promise<number> => {
  const existing = await db.getMaintenanceEventById(id);
  if (!existing) {
    throw new Error(`Maintenance event with id ${id} does not exist`);
  }

  // Validate times if both provided
  const startTime = data.start_date_time || existing.start_date_time;
  const endTime = data.end_date_time || existing.end_date_time;
  if (endTime <= startTime) {
    throw new Error("End date/time must be after start date/time");
  }

  return await db.updateMaintenanceEvent(id, data);
};

/**
 * Manually transition a maintenance event to a terminal status.
 * Allowed transitions: ONGOING → COMPLETED, SCHEDULED/READY/ONGOING → CANCELLED.
 * An event that already started has its end_date_time moved to the moment it was
 * ended (the record reflects what actually happened); an event that never started
 * keeps its planned window. See docs/adr/0006-manual-maintenance-event-transitions.md
 */
export const UpdateMaintenanceEventStatus = async (id: number, status: string): Promise<MaintenanceEventRecord> => {
  if (status !== GC.COMPLETED && status !== GC.CANCELLED) {
    throw new Error(`Invalid status: ${status}. Allowed values are ${GC.COMPLETED} and ${GC.CANCELLED}`);
  }
  const targetStatus = status as "COMPLETED" | "CANCELLED";

  const existing = await db.getMaintenanceEventById(id);
  if (!existing) {
    throw new Error(`Maintenance event with id ${id} does not exist`);
  }

  const allowedFrom: string[] = targetStatus === GC.COMPLETED ? [GC.ONGOING] : [GC.SCHEDULED, GC.READY, GC.ONGOING];
  if (!allowedFrom.includes(existing.status)) {
    throw new Error(`Cannot transition event from ${existing.status} to ${targetStatus}`);
  }

  if (existing.status === GC.ONGOING) {
    // Ended now, but never before its first minute nor after its planned end
    const endDateTime = Math.min(
      existing.end_date_time,
      Math.max(GetMinuteStartNowTimestampUTC(), existing.start_date_time + 60),
    );
    await db.updateMaintenanceEvent(id, { status: targetStatus, end_date_time: endDateTime });
  } else {
    await db.updateMaintenanceEventStatus(id, targetStatus);
  }

  const updated = await db.getMaintenanceEventById(id);
  if (!updated) {
    throw new Error(`Maintenance event with id ${id} does not exist`);
  }

  try {
    const siteData = await GetAllSiteData();
    const notificationSettings =
      siteData.globalMaintenanceNotificationSettings || seedSiteData.globalMaintenanceNotificationSettings;
    if (notificationSettings.event_types.ended) {
      const siteVars = siteDataToVariables(siteData);
      const siteUrl = siteVars.site_url;
      const maintenance = await db.getMaintenanceById(updated.maintenance_id);
      const eventDetailed: MaintenanceEventRecordDetailed = {
        ...updated,
        title: maintenance?.title || "",
        description: maintenance?.description || null,
      };
      await pushMaintenanceStatusChange(
        eventDetailed,
        targetStatus === GC.COMPLETED ? "**has been completed**" : "**has been cancelled**",
        targetStatus === GC.COMPLETED ? "completed" : "cancelled",
        targetStatus === GC.COMPLETED ? "Maintenance Completed" : "Maintenance Cancelled",
        siteUrl,
        maintenanceFormatOptions(siteData),
      );
    }
  } catch (err) {
    console.error(`Error sending ${targetStatus} notification for maintenance event ${id}:`, err);
  }

  return updated;
};

export const DeleteMaintenanceEvent = async (id: number): Promise<number> => {
  const existing = await db.getMaintenanceEventById(id);
  if (!existing) {
    throw new Error(`Maintenance event with id ${id} does not exist`);
  }

  return await db.deleteMaintenanceEvent(id);
};

// ============ Maintenance Updates ============

export const GetMaintenanceUpdates = async (maintenance_id: number): Promise<MaintenanceUpdateRecord[]> => {
  const events = await db.getMaintenanceEventsByMaintenanceId(maintenance_id);
  return await db.getMaintenanceUpdatesByEventIds(events.map((event) => event.id));
};

const parseUpdateMessage = (message: string): string => {
  const text = message?.trim();
  if (!text) {
    throw new Error("Update message is required");
  }
  return text;
};

const notifySubscribersOfUpdate = async (
  event: MaintenanceEventRecord,
  update: MaintenanceUpdateRecord,
): Promise<void> => {
  try {
    const visible = await getMaintenanceForSubscribers(event.maintenance_id);
    // The lists of ongoing and upcoming maintenances leave out an inactive one
    if (visible?.maintenance.status !== "ACTIVE") return;
    const siteData = await GetAllSiteData();
    const siteUrl = siteDataToVariables(siteData).site_url;
    const subject = `Maintenance Update: ${visible.maintenance.title}`;
    await subscriberQueue.push(
      {
        title: subject,
        update_subject: subject,
        update_text: update.message,
        update_id: `maintenance_${event.id}_update_${update.id}`,
        cta_url: `${siteUrl}maintenances/${event.id}`,
        cta_text: "View Maintenance Details",
        event_type: "maintenances",
        is_maintenance: true,
        ...maintenanceDetailsToVariables(
          {
            title: visible.maintenance.title,
            description: visible.maintenance.description,
            start_date_time: event.start_date_time,
            end_date_time: event.end_date_time,
          },
          formatMonitorNames(visible.monitors),
          maintenanceFormatOptions(siteData),
        ),
        is_maintenance_update: true,
        maintenance_update_text: update.message,
      },
      { deduplication: { id: `subscriber-maintenances-update-${update.id}` } },
    );
  } catch (err) {
    console.error(`Error sending subscriber notification for maintenance update ${update.id}:`, err);
  }
};

export const AddMaintenanceUpdate = async (event_id: number, message: string): Promise<MaintenanceUpdateRecord> => {
  const text = parseUpdateMessage(message);
  const event = await db.getMaintenanceEventById(event_id);
  if (!event) {
    throw new Error(`Maintenance event with id ${event_id} does not exist`);
  }

  const update = await db.insertMaintenanceUpdate(event.id, text, GetNowTimestampUTC());
  await notifySubscribersOfUpdate(event, update);
  return update;
};

const getExistingUpdate = async (event_id: number, id: number): Promise<MaintenanceUpdateRecord> => {
  const update = await db.getMaintenanceUpdate(event_id, id);
  if (!update) {
    throw new Error(`Update with id ${id} does not exist on maintenance event ${event_id}`);
  }
  return update;
};

export const UpdateMaintenanceUpdate = async (event_id: number, id: number, message: string): Promise<number> => {
  const text = parseUpdateMessage(message);
  const update = await getExistingUpdate(event_id, id);
  return await db.updateMaintenanceUpdate(update.id, text);
};

export const DeleteMaintenanceUpdate = async (event_id: number, id: number): Promise<number> => {
  const update = await getExistingUpdate(event_id, id);
  return await db.deleteMaintenanceUpdate(update.id);
};

// ============ Maintenance Monitors ============

export const AddMonitorToMaintenance = async (maintenance_id: number, monitor_tag: string): Promise<void> => {
  const maintenance = await db.getMaintenanceById(maintenance_id);
  if (!maintenance) {
    throw new Error(`Maintenance with id ${maintenance_id} does not exist`);
  }

  // Verify monitor exists
  const monitor = await db.getMonitorByTag(monitor_tag);
  if (!monitor) {
    throw new Error(`Monitor with tag ${monitor_tag} does not exist`);
  }

  await db.addMonitorToMaintenance({ maintenance_id, monitor_tag });
};

export const RemoveMonitorFromMaintenance = async (maintenance_id: number, monitor_tag: string): Promise<number> => {
  const maintenance = await db.getMaintenanceById(maintenance_id);
  if (!maintenance) {
    throw new Error(`Maintenance with id ${maintenance_id} does not exist`);
  }

  return await db.removeMonitorFromMaintenance(maintenance_id, monitor_tag);
};

export const GetMaintenanceMonitors = async (
  maintenance_id: number,
): Promise<Array<{ monitor_tag: string; monitor_impact: string }>> => {
  const records = await db.getMaintenanceMonitors(maintenance_id);
  return records.map((r) => ({ monitor_tag: r.monitor_tag, monitor_impact: r.monitor_impact }));
};

export const UpdateMaintenanceMonitorImpact = async (
  maintenance_id: number,
  monitor_tag: string,
  monitor_impact: "UP" | "DOWN" | "DEGRADED" | "MAINTENANCE",
): Promise<number> => {
  const maintenance = await db.getMaintenanceById(maintenance_id);
  if (!maintenance) {
    throw new Error(`Maintenance with id ${maintenance_id} does not exist`);
  }

  // Verify monitor is attached to this maintenance
  const monitors = await db.getMaintenanceMonitors(maintenance_id);
  const monitorExists = monitors.some((m) => m.monitor_tag === monitor_tag);
  if (!monitorExists) {
    throw new Error(`Monitor ${monitor_tag} is not attached to maintenance ${maintenance_id}`);
  }

  return await db.updateMonitorImpactInMaintenanceMonitors(maintenance_id, monitor_tag, monitor_impact);
};

// ============ Status Page Queries ============

export const GetActiveMaintenancesForStatusPage = async (
  start: number,
  end: number,
): Promise<MaintenanceEventRecord[]> => {
  // Get events in the time range
  const events = await db.getActiveMaintenanceEvents(start, end);
  return events;
};

export const GetMaintenanceEventsForMonitor = async (
  monitor_tag: string,
  start: number,
  end: number,
): Promise<MaintenanceEventRecord[]> => {
  return await db.getMaintenanceEventsForMonitor(monitor_tag, start, end);
};

// ============ Helper to check if RRULE is one-time ============
export const isOneTimeRrule = (rrule: string): boolean => {
  // One-time RRULEs typically have COUNT=1
  return rrule.includes("COUNT=1");
};

// ============ Helper to format duration ============
export const formatDurationSeconds = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
};

// ============ Scheduled Status Updates ============

/**
 * Update maintenance event statuses based on current time:
 * 1. SCHEDULED events starting within the reminder buffer → READY
 * 2. READY events where current time is within start/end → ONGOING
 * 3. ONGOING events where end_date_time has passed → COMPLETED
 */
export const UpdateMaintenanceEventStatuses = async (): Promise<void> => {
  const currentTimestamp = GetMinuteStartNowTimestampUTC();
  const siteData = await GetAllSiteData();
  const siteVars = siteDataToVariables(siteData);
  const siteUrl = siteVars.site_url;
  //get global maintenance notification settings
  const notificationSettings =
    siteData.globalMaintenanceNotificationSettings || seedSiteData.globalMaintenanceNotificationSettings;

  const reminderBufferSeconds = notificationSettings.reminder_buffer_hours * 3600;
  const format = maintenanceFormatOptions(siteData);
  try {
    // 1. Mark SCHEDULED events starting within the reminder buffer as READY
    const scheduledEvents = await db.getScheduledEventsStartingSoon(currentTimestamp, reminderBufferSeconds);
    for (const event of scheduledEvents) {
      if (!(await db.updateMaintenanceEventStatusIfUnchanged(event, GC.READY))) continue;
      console.log(`Maintenance event ${event.id} marked as READY (starts at ${event.start_date_time})`);
      const timeUntilStart = formatDistanceStrict(
        new Date(event.start_date_time * 1000),
        new Date(currentTimestamp * 1000),
      );
      if (notificationSettings.event_types.reminder) {
        await pushMaintenanceStatusChange(
          event,
          `**is starting in ${timeUntilStart}**`,
          "starting_soon",
          "Maintenance Starting Soon",
          siteUrl,
          { ...format, now: currentTimestamp },
        );
      }
    }

    // 2. Catch-up: SCHEDULED events that missed the READY window and already started → ONGOING
    const scheduledStartedEvents = await db.getScheduledEventsAlreadyStarted(currentTimestamp);
    for (const event of scheduledStartedEvents) {
      if (!(await db.updateMaintenanceEventStatusIfUnchanged(event, GC.ONGOING))) continue;
      console.log(`Maintenance event ${event.id} marked as ONGOING (catch-up from SCHEDULED)`);
      if (notificationSettings.event_types.started) {
        await pushMaintenanceStatusChange(
          event,
          "**is now in progress**",
          "ongoing",
          "Maintenance In Progress",
          siteUrl,
          format,
        );
      }
    }

    // 3. Mark READY events that are now in progress as ONGOING
    const readyEvents = await db.getReadyEventsInProgress(currentTimestamp);
    for (const event of readyEvents) {
      if (!(await db.updateMaintenanceEventStatusIfUnchanged(event, GC.ONGOING))) continue;
      console.log(`Maintenance event ${event.id} marked as ONGOING`);
      if (notificationSettings.event_types.started) {
        await pushMaintenanceStatusChange(
          event,
          "**is now in progress**",
          "ongoing",
          "Maintenance In Progress",
          siteUrl,
          format,
        );
      }
    }

    // 4. Mark ONGOING events that have ended as COMPLETED
    const ongoingEvents = await db.getOngoingEventsCompleted(currentTimestamp);
    for (const event of ongoingEvents) {
      if (!(await db.updateMaintenanceEventStatusIfUnchanged(event, GC.COMPLETED))) continue;
      console.log(`Maintenance event ${event.id} marked as COMPLETED`);
      if (notificationSettings.event_types.ended) {
        await pushMaintenanceStatusChange(
          event,
          "**has been completed**",
          "completed",
          "Maintenance Completed",
          siteUrl,
          format,
        );
      }
    }
  } catch (error) {
    console.error("Error updating maintenance event statuses:", error);
  }
};
