import { BaseRepository, type CountResult } from "./base.js";
import { GetDbType } from "../../tool.js";
import type {
  MaintenanceRecord,
  MaintenanceRecordInsert,
  MaintenanceMonitorRecord,
  MaintenanceMonitorRecordInsert,
  MaintenanceEventRecord,
  MaintenanceEventRecordInsert,
  MaintenanceFilter,
  MaintenanceEventFilter,
  MaintenanceEventRecordDetailed,
  MaintenanceEventsMonitorList,
  MaintenanceMonitorDetailRecord,
  MaintenanceUpdateRecord,
} from "../../types/db.js";
import GC from "../../../global-constants.js";

/**
 * Repository for maintenances, maintenance monitors, and maintenance events operations
 */
export class MaintenancesRepository extends BaseRepository {
  // ============ Maintenances ============

  async createMaintenance(data: MaintenanceRecordInsert): Promise<MaintenanceRecord> {
    const dbType = GetDbType();
    const insertData = {
      title: data.title,
      description: data.description || null,
      start_date_time: data.start_date_time,
      rrule: data.rrule,
      timezone: data.timezone || null,
      duration_seconds: data.duration_seconds,
      status: data.status || GC.ACTIVE,
      is_global: data.is_global || "YES",
      created_at: this.knex.fn.now(),
      updated_at: this.knex.fn.now(),
    };

    if (dbType === "postgresql") {
      const [maintenance] = await this.knex("maintenances").insert(insertData).returning("*");
      return maintenance;
    } else {
      const result = await this.knex("maintenances").insert(insertData);
      const id = result[0];
      return (await this.getMaintenanceById(id))!;
    }
  }

  async getMaintenanceById(id: number): Promise<MaintenanceRecord | undefined> {
    return await this.knex("maintenances").where("id", id).first();
  }

  async getMaintenancesByIds(ids: number[]): Promise<MaintenanceRecord[]> {
    if (ids.length === 0) return [];
    return await this.knex("maintenances").whereIn("id", ids);
  }

  async getAllMaintenances(filter?: MaintenanceFilter): Promise<MaintenanceRecord[]> {
    let query = this.knex("maintenances").select("*").whereRaw("1=1");

    if (filter?.status) {
      query = query.andWhere("status", filter.status);
    }
    if (filter?.id) {
      query = query.andWhere("id", filter.id);
    }

    return await query.orderBy("id", "desc");
  }

  async getMaintenancesPaginated(
    page: number,
    limit: number,
    filter?: MaintenanceFilter,
  ): Promise<MaintenanceRecord[]> {
    let query = this.knex("maintenances").select("*").whereRaw("1=1");

    if (filter?.status) {
      query = query.andWhere("status", filter.status);
    }

    return await query
      .orderBy("id", "desc")
      .limit(limit)
      .offset((page - 1) * limit);
  }

  async getMaintenancesCount(filter?: MaintenanceFilter): Promise<CountResult | undefined> {
    let query = this.knex("maintenances").count("id as count").whereRaw("1=1");

    if (filter?.status) {
      query = query.andWhere("status", filter.status);
    }

    return (await query.first()) as CountResult | undefined;
  }

  async updateMaintenance(id: number, data: Partial<MaintenanceRecordInsert>): Promise<number> {
    return await this.knex("maintenances")
      .where("id", id)
      .update({
        ...data,
        updated_at: this.knex.fn.now(),
      });
  }

  async deleteMaintenance(id: number): Promise<number> {
    return await this.knex("maintenances").where("id", id).del();
  }

  // ============ Maintenance Monitors ============

  async addMonitorToMaintenance(data: MaintenanceMonitorRecordInsert): Promise<void> {
    await this.knex("maintenance_monitors")
      .insert({
        maintenance_id: data.maintenance_id,
        monitor_tag: data.monitor_tag,
        created_at: this.knex.fn.now(),
        updated_at: this.knex.fn.now(),
      })
      .onConflict(["maintenance_id", "monitor_tag"])
      .ignore();
  }

  async addMonitorsToMaintenance(maintenance_id: number, monitor_tags: string[]): Promise<void> {
    if (monitor_tags.length === 0) return;

    const insertData = monitor_tags.map((tag) => ({
      maintenance_id,
      monitor_tag: tag,
      created_at: this.knex.fn.now(),
      updated_at: this.knex.fn.now(),
    }));

    await this.knex("maintenance_monitors").insert(insertData).onConflict(["maintenance_id", "monitor_tag"]).ignore();
  }

  async addMonitorsToMaintenanceWithStatus(
    maintenance_id: number,
    monitors: Array<{ monitor_tag: string; monitor_impact: string }>,
  ): Promise<void> {
    if (monitors.length === 0) return;

    const insertData = monitors.map((m) => ({
      maintenance_id,
      monitor_tag: m.monitor_tag,
      monitor_impact: m.monitor_impact,
      created_at: this.knex.fn.now(),
      updated_at: this.knex.fn.now(),
    }));

    await this.knex("maintenance_monitors")
      .insert(insertData)
      .onConflict(["maintenance_id", "monitor_tag"])
      .merge(["monitor_impact", "updated_at"]);
  }

  async removeMonitorFromMaintenance(maintenance_id: number, monitor_tag: string): Promise<number> {
    return await this.knex("maintenance_monitors").where({ maintenance_id, monitor_tag }).del();
  }

  async removeAllMonitorsFromMaintenance(maintenance_id: number): Promise<number> {
    return await this.knex("maintenance_monitors").where({ maintenance_id }).del();
  }

  async deleteMaintenanceMonitorsByTag(monitor_tag: string): Promise<number> {
    return await this.knex("maintenance_monitors").where({ monitor_tag }).del();
  }

  //update monitor impact in maintenance_monitors table
  async updateMonitorImpactInMaintenanceMonitors(
    maintenance_id: number,
    monitor_tag: string,
    monitor_impact: string,
  ): Promise<number> {
    return await this.knex("maintenance_monitors").where({ maintenance_id, monitor_tag }).update({
      monitor_impact,
      updated_at: this.knex.fn.now(),
    });
  }

  async getMaintenanceMonitors(maintenance_id: number): Promise<MaintenanceMonitorRecord[]> {
    return await this.knex("maintenance_monitors").where("maintenance_id", maintenance_id);
  }

  async getMonitorsByMaintenanceId(maintenance_id: number): Promise<MaintenanceMonitorDetailRecord[]> {
    return await this.knex("maintenance_monitors")
      .join("monitors", "maintenance_monitors.monitor_tag", "monitors.tag")
      .where("maintenance_monitors.maintenance_id", maintenance_id)
      .andWhere("monitors.is_hidden", "NO")
      .select(
        "maintenance_monitors.*",
        "monitors.name as monitor_name",
        "monitors.image as monitor_image",
        "monitors.description as monitor_description",
      );
  }

  async getMaintenancesForMonitor(monitor_tag: string, status?: "ACTIVE" | "INACTIVE"): Promise<MaintenanceRecord[]> {
    let query = this.knex("maintenances")
      .join("maintenance_monitors", "maintenances.id", "maintenance_monitors.maintenance_id")
      .where("maintenance_monitors.monitor_tag", monitor_tag)
      .select("maintenances.*");

    if (status) {
      query = query.andWhere("maintenances.status", status);
    }

    return await query;
  }

  // ============ Maintenance Events ============

  async createMaintenanceEvent(data: MaintenanceEventRecordInsert): Promise<MaintenanceEventRecord> {
    const dbType = GetDbType();
    const insertData = {
      maintenance_id: data.maintenance_id,
      start_date_time: data.start_date_time,
      end_date_time: data.end_date_time,
      status: data.status || GC.SCHEDULED,
      created_at: this.knex.fn.now(),
      updated_at: this.knex.fn.now(),
    };

    if (dbType === "postgresql") {
      const [event] = await this.knex("maintenances_events").insert(insertData).returning("*");
      return event;
    } else {
      const result = await this.knex("maintenances_events").insert(insertData);
      const id = result[0];
      return (await this.getMaintenanceEventById(id))!;
    }
  }

  async getMaintenanceEventById(id: number): Promise<MaintenanceEventRecord | undefined> {
    return await this.knex("maintenances_events").where("id", id).first();
  }

  async getMaintenanceEventsByMaintenanceId(maintenance_id: number): Promise<MaintenanceEventRecord[]> {
    return await this.knex("maintenances_events")
      .where("maintenance_id", maintenance_id)
      .orderBy("start_date_time", "asc")
      .orderBy("id", "asc");
  }

  /**
   * Get maintenance events with limited past and upcoming events
   * Returns limited past events + current events + limited upcoming events
   */
  async getMaintenanceEventsByMaintenanceIdWithLimits(
    maintenance_id: number,
    currentTimestamp: number,
    pastLimit: number = 5,
    daysInPast: number = 7,
    upcomingLimit: number = 10,
    daysInFuture: number = 30,
  ): Promise<MaintenanceEventRecord[]> {
    const pastTimestamp = currentTimestamp - daysInPast * 24 * 60 * 60;
    const futureTimestamp = currentTimestamp + daysInFuture * 24 * 60 * 60;

    // Get current/ongoing events (events that span the current time)
    const currentEvents = await this.knex("maintenances_events")
      .where("maintenance_id", maintenance_id)
      .andWhere("start_date_time", "<=", currentTimestamp)
      .andWhere("end_date_time", ">=", currentTimestamp)
      .orderBy("start_date_time", "asc");

    // Get past events (limited) - events that ended before now
    const pastEvents = await this.knex("maintenances_events")
      .where("maintenance_id", maintenance_id)
      .andWhere("end_date_time", "<", currentTimestamp)
      .andWhere("end_date_time", ">=", pastTimestamp)
      .orderBy("end_date_time", "desc")
      .limit(pastLimit);

    // Get upcoming events (limited) - events that start after now
    const upcomingEvents = await this.knex("maintenances_events")
      .where("maintenance_id", maintenance_id)
      .andWhere("start_date_time", ">", currentTimestamp)
      .andWhere("start_date_time", "<=", futureTimestamp)
      .orderBy("start_date_time", "asc")
      .limit(upcomingLimit);

    // Combine and sort by start_date_time (past reversed to be chronological, then current, then upcoming)
    const allEvents = [...pastEvents.reverse(), ...currentEvents, ...upcomingEvents];
    return allEvents;
  }

  async getMaintenanceEvents(filter?: MaintenanceEventFilter): Promise<MaintenanceEventRecord[]> {
    let query = this.knex("maintenances_events").select("*").whereRaw("1=1");

    if (filter?.maintenance_id) {
      query = query.andWhere("maintenance_id", filter.maintenance_id);
    }
    if (filter?.status) {
      query = query.andWhere("status", filter.status);
    }
    if (filter?.id) {
      query = query.andWhere("id", filter.id);
    }

    return await query.orderBy("start_date_time", "desc");
  }

  async getActiveMaintenanceEvents(start: number, end: number): Promise<MaintenanceEventRecord[]> {
    return await this.knex("maintenances_events")
      .whereIn("status", [GC.SCHEDULED, GC.ONGOING])
      .andWhere("start_date_time", "<=", end)
      .andWhere("end_date_time", ">=", start)
      .orderBy("start_date_time", "asc");
  }

  async getMaintenanceEventsForMonitor(
    monitor_tag: string,
    start: number,
    end: number,
  ): Promise<MaintenanceEventRecord[]> {
    return await this.knex("maintenances_events")
      .join("maintenance_monitors", "maintenances_events.maintenance_id", "maintenance_monitors.maintenance_id")
      .where("maintenance_monitors.monitor_tag", monitor_tag)
      .andWhere("maintenances_events.start_date_time", "<=", end)
      .andWhere("maintenances_events.end_date_time", ">=", start)
      .select("maintenances_events.*");
  }

  async getMaintenancesByMonitorTagRealtime(
    monitor_tag: string,
    timestamp: number,
  ): Promise<
    Array<{ id: number; start_date_time: number; end_date_time: number | null; monitor_impact: string | null }>
  > {
    return await this.knex("maintenances_events as me")
      .select(
        "me.id as id",
        "me.start_date_time as start_date_time",
        "me.end_date_time as end_date_time",
        "mm.monitor_impact",
      )
      .innerJoin("maintenance_monitors as mm", "me.maintenance_id", "mm.maintenance_id")
      .innerJoin("maintenances as m", "me.maintenance_id", "m.id")
      .where("mm.monitor_tag", monitor_tag)
      .andWhere("me.start_date_time", "<=", timestamp)
      .andWhere("me.end_date_time", ">=", timestamp)
      .whereIn("me.status", [GC.SCHEDULED, GC.READY, GC.ONGOING])
      .andWhere("m.status", GC.ACTIVE);
  }

  async updateMaintenanceEvent(id: number, data: Partial<MaintenanceEventRecordInsert>): Promise<number> {
    return await this.knex("maintenances_events")
      .where("id", id)
      .update({
        ...data,
        updated_at: this.knex.fn.now(),
      });
  }

  async updateMaintenanceEventStatus(id: number, status: string): Promise<number> {
    return await this.knex("maintenances_events").where("id", id).update({
      status,
      updated_at: this.knex.fn.now(),
    });
  }

  /** Change the status, unless the status or the times of the event changed after it was read. Returns 0 then. */
  async updateMaintenanceEventStatusIfUnchanged(event: MaintenanceEventRecord, status: string): Promise<number> {
    const { id, start_date_time, end_date_time } = event;
    return await this.knex("maintenances_events")
      .where({ id, start_date_time, end_date_time, status: event.status })
      .update({ status, updated_at: this.knex.fn.now() });
  }

  /** The current or next event, or else the last one. A cancelled event only when all are cancelled. */
  async getNearestMaintenanceEvent(maintenance_id: number, now: number): Promise<MaintenanceEventRecord | undefined> {
    const events = () => this.knex("maintenances_events").where({ maintenance_id });
    const notCancelled = () => events().whereNot("status", GC.CANCELLED);
    return (
      (await notCancelled().andWhere("end_date_time", ">", now).orderBy("start_date_time", "asc").first()) ??
      (await notCancelled().orderBy("start_date_time", "desc").first()) ??
      (await events().orderBy("start_date_time", "desc").first())
    );
  }

  /**
   * Get SCHEDULED maintenance events that are about to start within the next N seconds
   * These should be marked as READY
   */
  async getScheduledEventsStartingSoon(
    currentTimestamp: number,
    withinSeconds: number,
  ): Promise<MaintenanceEventRecordDetailed[]> {
    const futureTimestamp = currentTimestamp + withinSeconds;
    return await this.knex("maintenances_events")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .where("maintenances_events.status", GC.SCHEDULED)
      .andWhere("maintenances.status", GC.ACTIVE)
      .andWhere("maintenances_events.start_date_time", ">", currentTimestamp)
      .andWhere("maintenances_events.start_date_time", "<=", futureTimestamp)
      .select("maintenances_events.*", "maintenances.title", "maintenances.description");
  }

  /**
   * Get SCHEDULED maintenance events where start_date_time has already passed
   * but end_date_time hasn't. These missed the READY window and should transition
   * directly to ONGOING.
   */
  async getScheduledEventsAlreadyStarted(currentTimestamp: number): Promise<MaintenanceEventRecordDetailed[]> {
    return await this.knex("maintenances_events")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .where("maintenances_events.status", GC.SCHEDULED)
      .andWhere("maintenances.status", GC.ACTIVE)
      .andWhere("maintenances_events.start_date_time", "<=", currentTimestamp)
      .andWhere("maintenances_events.end_date_time", ">=", currentTimestamp)
      .select("maintenances_events.*", "maintenances.title", "maintenances.description");
  }

  /**
   * Get READY maintenance events where current timestamp falls within start and end
   * These should be marked as ONGOING
   */
  async getReadyEventsInProgress(currentTimestamp: number): Promise<MaintenanceEventRecordDetailed[]> {
    return await this.knex("maintenances_events")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .where("maintenances_events.status", GC.READY)
      .andWhere("maintenances.status", GC.ACTIVE)
      .andWhere("maintenances_events.start_date_time", "<=", currentTimestamp)
      .andWhere("maintenances_events.end_date_time", ">=", currentTimestamp)
      .select("maintenances_events.*", "maintenances.title", "maintenances.description");
  }

  /**
   * Get ONGOING maintenance events where end_date_time has passed
   * These should be marked as COMPLETED
   */
  async getOngoingEventsCompleted(currentTimestamp: number): Promise<MaintenanceEventRecordDetailed[]> {
    return await this.knex("maintenances_events")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .where("maintenances_events.status", GC.ONGOING)
      .andWhere("maintenances_events.end_date_time", "<", currentTimestamp)
      .select("maintenances_events.*", "maintenances.title", "maintenances.description");
  }

  async deleteMaintenanceEvent(id: number): Promise<number> {
    return await this.knex("maintenances_events").where("id", id).del();
  }

  // ============ Maintenance Updates ============

  async insertMaintenanceUpdate(
    event_id: number,
    message: string,
    posted_at: number,
  ): Promise<MaintenanceUpdateRecord> {
    const insertData = {
      event_id,
      message,
      posted_at,
      created_at: this.knex.fn.now(),
      updated_at: this.knex.fn.now(),
    };

    if (GetDbType() === "postgresql") {
      const [update] = await this.knex("maintenance_updates").insert(insertData).returning("*");
      return update;
    }
    const [id] = await this.knex("maintenance_updates").insert(insertData);
    return (await this.getMaintenanceUpdate(event_id, id))!;
  }

  /** The updates of the events, newest first */
  async getMaintenanceUpdatesByEventIds(event_ids: number[]): Promise<MaintenanceUpdateRecord[]> {
    const batchSize = 10_000; // SQLite takes at most 32,766 values in one query
    const updates: MaintenanceUpdateRecord[][] = [];
    for (let i = 0; i < event_ids.length; i += batchSize) {
      updates.push(await this.knex("maintenance_updates").whereIn("event_id", event_ids.slice(i, i + batchSize)));
    }
    return updates.flat().sort((a, b) => b.posted_at - a.posted_at || b.id - a.id);
  }

  async getMaintenanceUpdate(event_id: number, id: number): Promise<MaintenanceUpdateRecord | undefined> {
    return await this.knex("maintenance_updates").where({ event_id, id }).first();
  }

  async updateMaintenanceUpdate(id: number, message: string): Promise<number> {
    return await this.knex("maintenance_updates").where({ id }).update({ message, updated_at: this.knex.fn.now() });
  }

  async deleteMaintenanceUpdate(id: number): Promise<number> {
    return await this.knex("maintenance_updates").where({ id }).del();
  }

  async getOngoingMaintenanceEventsByMonitorTags(
    timestamp: number,
    monitorTags: string[],
  ): Promise<MaintenanceEventRecordDetailed[]> {
    return await this.knex("maintenances_events")
      .distinct("maintenances_events.*", "maintenances.title", "maintenances.description")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .join("maintenance_monitors", "maintenances_events.maintenance_id", "maintenance_monitors.maintenance_id")
      .whereIn("maintenance_monitors.monitor_tag", monitorTags)
      .andWhere("maintenances.status", GC.ACTIVE)
      .whereIn("maintenances_events.status", [GC.ONGOING])
      .andWhere("maintenances_events.start_date_time", "<=", timestamp)
      .andWhere("maintenances_events.end_date_time", ">=", timestamp)
      .orderBy("maintenances_events.start_date_time", "desc");
  }

  async getUpcomingMaintenanceEventsByMonitorTags(
    currentTimestamp: number,
    futureTimestamp: number,
    monitorTags: string[],
    maxCount: number = 10,
  ): Promise<MaintenanceEventRecordDetailed[]> {
    return await this.knex("maintenances_events")
      .distinct("maintenances_events.*", "maintenances.title", "maintenances.description")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .join("maintenance_monitors", "maintenances_events.maintenance_id", "maintenance_monitors.maintenance_id")
      .whereIn("maintenance_monitors.monitor_tag", monitorTags)
      .andWhere("maintenances.status", GC.ACTIVE)
      .andWhere("maintenances_events.status", GC.SCHEDULED)
      .andWhere("maintenances_events.start_date_time", ">", currentTimestamp)
      .andWhere("maintenances_events.start_date_time", "<=", futureTimestamp)
      .orderBy("maintenances_events.start_date_time", "asc")
      .limit(maxCount);
  }

  // ============ Maintenance Events for Monitor List ============

  /**
   * Get ongoing maintenance events for a list of monitors
   * Returns maintenance events that are currently in progress
   * Includes both SCHEDULED and ONGOING statuses since a scheduled event
   * that has started should be considered ongoing
   */
  async getOngoingMaintenanceEventsForMonitorList(
    timestamp: number,
    monitorTags: string[],
  ): Promise<MaintenanceEventsMonitorList[]> {
    const rows = await this.knex("maintenances_events")
      .select(
        "maintenances_events.id",
        "maintenances.title",
        "maintenances.description",
        "maintenances_events.start_date_time",
        "maintenances_events.end_date_time",
        "maintenance_monitors.monitor_tag",
        "maintenance_monitors.monitor_impact",
        "monitors.name as monitor_name",
        "monitors.image as monitor_image",
        "monitors.is_hidden as monitor_is_hidden",
        "maintenances_events.created_at",
        "maintenances_events.updated_at",
        "maintenances_events.status as status",
        "maintenances.is_global as is_global",
      )
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .leftJoin("maintenance_monitors", "maintenances_events.maintenance_id", "maintenance_monitors.maintenance_id")
      .leftJoin("monitors", "maintenance_monitors.monitor_tag", "monitors.tag")
      .where(function () {
        this.where((tagged) =>
          tagged.whereIn("maintenance_monitors.monitor_tag", monitorTags).andWhere("monitors.is_hidden", "NO"),
        ).orWhere("maintenances.is_global", "YES");
      })
      .andWhere("maintenances.status", GC.ACTIVE)
      .whereIn("maintenances_events.status", [GC.ONGOING])
      .andWhere("maintenances_events.start_date_time", "<=", timestamp)
      .andWhere("maintenances_events.end_date_time", ">=", timestamp)
      .orderBy("maintenances_events.start_date_time", "desc");
    return this.groupMaintenancesByIdForMonitorList(rows);
  }
  async getAllGlobalOngoingMaintenanceEvents(
    timestamp: number,
    tags?: string[],
  ): Promise<MaintenanceEventsMonitorList[]> {
    const query = this.knex("maintenances_events")
      .select(
        "maintenances_events.id",
        "maintenances.title",
        "maintenances.description",
        "maintenances_events.start_date_time",
        "maintenances_events.end_date_time",
        "maintenance_monitors.monitor_tag",
        "maintenance_monitors.monitor_impact",
        "monitors.name as monitor_name",
        "monitors.image as monitor_image",
        "monitors.is_hidden as monitor_is_hidden",
        "maintenances_events.created_at",
        "maintenances_events.updated_at",
        "maintenances_events.status as status",
        "maintenances.is_global as is_global",
      )
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .leftJoin("maintenance_monitors", "maintenances_events.maintenance_id", "maintenance_monitors.maintenance_id")
      .leftJoin("monitors", "maintenance_monitors.monitor_tag", "monitors.tag");

    if (tags && tags.length > 0) {
      query.whereIn("maintenance_monitors.monitor_tag", tags).andWhere("monitors.is_hidden", "NO");
    } else {
      query.where("maintenances.is_global", "YES");
    }

    const rows = await query
      .andWhere("maintenances.status", GC.ACTIVE)
      .whereIn("maintenances_events.status", [GC.ONGOING])
      .andWhere("maintenances_events.start_date_time", "<=", timestamp)
      .andWhere("maintenances_events.end_date_time", ">=", timestamp)
      .orderBy("maintenances_events.start_date_time", "desc");
    return this.groupMaintenancesByIdForMonitorList(rows);
  }

  /** Events of the same maintenance that are also upcoming and come first. */
  private earlierUpcomingEvent(timestamp: number) {
    const start = this.knex.ref("maintenances_events.start_date_time");
    const id = this.knex.ref("maintenances_events.id");
    return this.knex("maintenances_events as earlier")
      .select(1)
      .where("earlier.maintenance_id", this.knex.ref("maintenances_events.maintenance_id"))
      .whereIn("earlier.status", [GC.SCHEDULED, GC.READY])
      .andWhere("earlier.start_date_time", ">", timestamp)
      .andWhere((before) =>
        before
          .where("earlier.start_date_time", "<", start)
          .orWhere((tie) => tie.where("earlier.start_date_time", "=", start).andWhere("earlier.id", "<", id)),
      );
  }

  /**
   * Joins for the public maintenance lists: each event with its visible monitors, or global.
   */
  private visibleMaintenanceEvents(monitorTags: string[]) {
    return this.knex("maintenances_events")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .leftJoin("maintenance_monitors", "maintenances_events.maintenance_id", "maintenance_monitors.maintenance_id")
      .leftJoin("monitors", "maintenance_monitors.monitor_tag", "monitors.tag")
      .where(function () {
        this.where((tagged) =>
          tagged.whereIn("maintenance_monitors.monitor_tag", monitorTags).andWhere("monitors.is_hidden", "NO"),
        ).orWhere("maintenances.is_global", "YES");
      });
  }

  /**
   * Get past/completed maintenance events for a list of monitors
   * Returns maintenance events that ended within the specified days
   */
  async getPastMaintenanceEventsForMonitorList(
    timestamp: number,
    monitorTags: string[],
    limit: number,
    daysInPast: number,
  ): Promise<MaintenanceEventsMonitorList[]> {
    const pastTimestamp = timestamp - daysInPast * 24 * 60 * 60;
    // The limit sits in a derived table so it counts events, not joined monitor rows.
    const picked = this.visibleMaintenanceEvents(monitorTags)
      .select("maintenances_events.id", "maintenances_events.end_date_time")
      .andWhere("maintenances_events.end_date_time", "<", timestamp)
      .andWhere("maintenances_events.end_date_time", ">=", pastTimestamp)
      .whereIn("maintenances_events.status", [GC.COMPLETED])
      .groupBy("maintenances_events.id", "maintenances_events.end_date_time")
      .orderBy("maintenances_events.end_date_time", "desc")
      .orderBy("maintenances_events.id", "desc")
      .limit(limit)
      .as("picked");

    const rows = await this.visibleMaintenanceEvents(monitorTags)
      .join(picked, "picked.id", "maintenances_events.id")
      .select(
        "maintenances_events.id",
        "maintenances.title",
        "maintenances.description",
        "maintenances_events.start_date_time",
        "maintenances_events.end_date_time",
        "maintenance_monitors.monitor_tag",
        "maintenance_monitors.monitor_impact",
        "monitors.name as monitor_name",
        "monitors.image as monitor_image",
        "monitors.is_hidden as monitor_is_hidden",
        "maintenances_events.created_at",
        "maintenances_events.updated_at",
        "maintenances.is_global as is_global",
      )
      .orderBy("maintenances_events.end_date_time", "desc")
      .orderBy("maintenances_events.id", "desc");

    return this.groupMaintenancesByIdForMonitorList(rows);
  }

  /**
   * Get upcoming maintenance events for a list of monitors
   * Returns scheduled maintenance events within the specified days
   */
  async getUpcomingMaintenanceEventsForMonitorList(
    timestamp: number,
    monitorTags: string[],
    limit: number,
    daysInFuture: number,
  ): Promise<MaintenanceEventsMonitorList[]> {
    if (limit <= 0) {
      return [];
    }

    const futureTimestamp = timestamp + daysInFuture * 24 * 60 * 60;
    // The limit sits in a derived table so it counts events, not joined monitor rows.
    const picked = this.visibleMaintenanceEvents(monitorTags)
      .select("maintenances_events.id", "maintenances_events.start_date_time")
      .andWhere("maintenances.status", GC.ACTIVE)
      .whereIn("maintenances_events.status", [GC.SCHEDULED, GC.READY])
      .andWhere("maintenances_events.start_date_time", ">", timestamp)
      .andWhere("maintenances_events.start_date_time", "<=", futureTimestamp)
      .whereNotExists(this.earlierUpcomingEvent(timestamp))
      .groupBy("maintenances_events.id", "maintenances_events.start_date_time")
      .orderBy("maintenances_events.start_date_time", "asc")
      .orderBy("maintenances_events.id", "asc")
      .limit(limit)
      .as("picked");

    const rows = await this.visibleMaintenanceEvents(monitorTags)
      .join(picked, "picked.id", "maintenances_events.id")
      .select(
        "maintenances_events.id",
        "maintenances.title",
        "maintenances.description",
        "maintenances_events.start_date_time",
        "maintenances_events.end_date_time",
        "maintenance_monitors.monitor_tag",
        "maintenance_monitors.monitor_impact",
        "monitors.name as monitor_name",
        "monitors.image as monitor_image",
        "monitors.is_hidden as monitor_is_hidden",
        "maintenances_events.created_at",
        "maintenances_events.updated_at",
        "maintenances_events.status as status",
        "maintenances.is_global as is_global",
      )
      .orderBy("maintenances_events.start_date_time", "asc")
      .orderBy("maintenances_events.id", "asc");

    return this.groupMaintenancesByIdForMonitorList(rows);
  }

  /**
   * Get maintenance events within a date range for the events page
   * Returns maintenance events that started within the given date range and are global or affect a monitor that is not hidden
   * With monitorTags, a non-global event must affect one of those monitors
   */
  async getMaintenanceEventsForEventsByDateRange(
    startTs: number,
    endTs: number,
    monitorTags?: string[],
  ): Promise<MaintenanceEventsMonitorList[]> {
    const query = this.knex("maintenances_events")
      .select(
        "maintenances_events.id",
        "maintenances.title",
        "maintenances.description",
        "maintenances_events.start_date_time",
        "maintenances_events.end_date_time",
        "maintenance_monitors.monitor_tag",
        "maintenance_monitors.monitor_impact",
        "monitors.name as monitor_name",
        "monitors.image as monitor_image",
        "monitors.is_hidden as monitor_is_hidden",
        "maintenances_events.created_at",
        "maintenances_events.updated_at",
        "maintenances_events.status as status",
        "maintenances.is_global as is_global",
      )
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .leftJoin("maintenance_monitors", "maintenances_events.maintenance_id", "maintenance_monitors.maintenance_id")
      .leftJoin("monitors", "maintenance_monitors.monitor_tag", "monitors.tag")
      .andWhere("maintenances_events.start_date_time", ">=", startTs)
      .andWhere("maintenances_events.start_date_time", "<=", endTs)
      .andWhere(function () {
        this.where((visible) => {
          visible.where("monitors.is_hidden", "NO");
          if (monitorTags) visible.whereIn("maintenance_monitors.monitor_tag", monitorTags);
        }).orWhere("maintenances.is_global", "YES");
      });

    const rows = await query.orderBy("maintenances_events.start_date_time", "desc");

    return this.groupMaintenancesByIdForMonitorList(rows);
  }

  async getMaintenanceEventsForEventsByDateRangeMonitor(
    startTs: number,
    endTs: number,
    monitorTag: string,
  ): Promise<MaintenanceEventsMonitorList[]> {
    const rows = await this.knex("maintenances_events")
      .select(
        "maintenances_events.id",
        "maintenances.title",
        "maintenances.description",
        "maintenances_events.start_date_time",
        "maintenances_events.end_date_time",
        "maintenance_monitors.monitor_tag",
        "maintenance_monitors.monitor_impact",
        "monitors.name as monitor_name",
        "monitors.image as monitor_image",
        "monitors.is_hidden as monitor_is_hidden",
        "maintenances_events.created_at",
        "maintenances_events.updated_at",
        "maintenances_events.status as status",
        "maintenances.is_global as is_global",
      )
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .leftJoin("maintenance_monitors", "maintenances_events.maintenance_id", "maintenance_monitors.maintenance_id")
      .leftJoin("monitors", "maintenance_monitors.monitor_tag", "monitors.tag")
      .andWhere("maintenances_events.start_date_time", ">=", startTs)
      .andWhere("maintenances_events.start_date_time", "<=", endTs)
      .andWhere("maintenance_monitors.monitor_tag", monitorTag)
      .orderBy("maintenances_events.start_date_time", "desc");

    return this.groupMaintenancesByIdForMonitorList(rows);
  }

  /**
   * Group raw maintenance rows by maintenance event ID, aggregating monitors and updates into arrays
   * Filters out hidden monitors
   */
  private async groupMaintenancesByIdForMonitorList(rows: any[]): Promise<MaintenanceEventsMonitorList[]> {
    const maintenanceMap = new Map<number, MaintenanceEventsMonitorList>();

    for (const row of rows) {
      if (!maintenanceMap.has(row.id)) {
        maintenanceMap.set(row.id, {
          id: row.id,
          title: row.title,
          description: row.description,
          start_date_time: row.start_date_time,
          end_date_time: row.end_date_time,
          status: row.status,
          is_global: row.is_global,
          created_at: row.created_at,
          updated_at: row.updated_at,
          monitors: [],
          updates: [],
        });
      }

      const maintenance = maintenanceMap.get(row.id)!;
      // Only add monitor if it exists and is not hidden
      if (row.monitor_tag && row.monitor_is_hidden !== "YES") {
        maintenance.monitors.push({
          monitor_tag: row.monitor_tag,
          monitor_name: row.monitor_name,
          monitor_image: row.monitor_image,
          monitor_impact: row.monitor_impact,
        });
      }
    }

    for (const update of await this.getMaintenanceUpdatesByEventIds([...maintenanceMap.keys()])) {
      maintenanceMap.get(update.event_id)!.updates.push(update);
    }

    return Array.from(maintenanceMap.values());
  }

  /**
   * Get maintenance events with maintenance details for API listing
   * Supports filtering by monitor tags, event status, maintenance_id, and start_date_time
   * Returns paginated results with total count
   */
  async getMaintenanceEventsWithDetails(options: {
    startFromTimestamp: number;
    page: number;
    limit: number;
    monitorTags?: string[];
    eventStatus?: string;
    maintenanceId?: number;
  }): Promise<{ events: any[]; total: number }> {
    const { startFromTimestamp, page, limit, monitorTags, eventStatus, maintenanceId } = options;

    // Build base query
    let query = this.knex("maintenances_events")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .select(
        "maintenances_events.id as event_id",
        "maintenances_events.maintenance_id",
        "maintenances_events.start_date_time as event_start_date_time",
        "maintenances_events.end_date_time as event_end_date_time",
        "maintenances_events.status as event_status",
        "maintenances.title as maintenance_title",
        "maintenances.description as maintenance_description",
        "maintenances.status as maintenance_status",
        "maintenances.rrule as maintenance_rrule",
        "maintenances.duration_seconds as maintenance_duration_seconds",
      )
      .where("maintenances_events.start_date_time", ">=", startFromTimestamp);

    // Apply event status filter
    if (eventStatus) {
      query = query.andWhere("maintenances_events.status", eventStatus);
    }

    // Apply maintenance_id filter
    if (maintenanceId) {
      query = query.andWhere("maintenances_events.maintenance_id", maintenanceId);
    }

    // Apply monitors filter - get events for maintenances that include any of the specified monitors
    if (monitorTags && monitorTags.length > 0) {
      query = query.whereIn("maintenances_events.maintenance_id", function () {
        this.select("maintenance_id").from("maintenance_monitors").whereIn("monitor_tag", monitorTags);
      });
    }

    // Get total count
    const countQuery = this.knex("maintenances_events")
      .join("maintenances", "maintenances_events.maintenance_id", "maintenances.id")
      .where("maintenances_events.start_date_time", ">=", startFromTimestamp);

    if (eventStatus) {
      countQuery.andWhere("maintenances_events.status", eventStatus);
    }
    if (maintenanceId) {
      countQuery.andWhere("maintenances_events.maintenance_id", maintenanceId);
    }
    if (monitorTags && monitorTags.length > 0) {
      countQuery.whereIn("maintenances_events.maintenance_id", function () {
        this.select("maintenance_id").from("maintenance_monitors").whereIn("monitor_tag", monitorTags);
      });
    }

    const totalResult = await countQuery.count("maintenances_events.id as count").first();
    const total = totalResult ? Number(totalResult.count) : 0;

    // Apply ordering and pagination
    const events = await query
      .orderBy("maintenances_events.start_date_time", "asc")
      .limit(limit)
      .offset((page - 1) * limit);

    return { events, total };
  }
}
