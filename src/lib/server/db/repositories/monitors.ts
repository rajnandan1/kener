import { isDeepStrictEqual } from "node:util";
import type { Knex as KnexType } from "knex";
import { BaseRepository, type MonitorFilter, type CountResult } from "./base.js";
import type { MonitorRecord, MonitorRecordInsert } from "../../types/db.js";
import { IsSqlDbType, SQL_DB_TYPE_RULE } from "../../../anywhere.js";

/**
 * Clamp the Confirmation Threshold to its 1–60 invariant at the data layer, so the bound holds
 * for every app write path (v4 API, manage API, clone, group), not only the v4 API validator.
 * A non-finite/missing value defaults to 1 (off).
 */
function clampConfirmationThreshold(value: number | null | undefined): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 1;
  return Math.min(60, Math.max(1, n));
}

/** The save of an SQL monitor whose `dbType` Kener does not support. The API and the dashboard answer 400. */
export class SqlDbTypeError extends Error {
  constructor() {
    super(SQL_DB_TYPE_RULE);
    this.name = "SqlDbTypeError";
  }
}

type TypedMonitor = Pick<MonitorRecordInsert, "monitor_type" | "type_data">;

function dbTypeOf(monitor: TypedMonitor): unknown {
  try {
    return JSON.parse(monitor.type_data ?? "null")?.dbType;
  } catch {
    return undefined; // type_data that is not JSON has no dbType.
  }
}

const hasRefusedDbType = (monitor: TypedMonitor) => monitor.monitor_type === "SQL" && !IsSqlDbType(dbTypeOf(monitor));

/**
 * Repository for monitors CRUD operations
 */
export class MonitorsRepository extends BaseRepository {
  async getMonitorsByTags(tags: string[]): Promise<MonitorRecord[]> {
    return await this.knex("monitors").whereIn("tag", tags);
  }

  async getMonitorsByTag(tag: string): Promise<MonitorRecord | undefined> {
    return await this.knex("monitors").where("tag", tag).first();
  }

  /** Throws SqlDbTypeError for an SQL monitor whose `dbType` Kener does not support. */
  async insertMonitor(data: MonitorRecordInsert): Promise<number[]> {
    if (hasRefusedDbType(data)) throw new SqlDbTypeError();
    return await this.knex("monitors").insert({
      tag: data.tag,
      name: data.name,
      description: data.description,
      image: data.image,
      cron: data.cron,
      default_status: data.default_status,
      status: data.status,
      category_name: data.category_name,
      monitor_type: data.monitor_type,
      type_data: data.type_data,
      day_degraded_minimum_count: data.day_degraded_minimum_count,
      day_down_minimum_count: data.day_down_minimum_count,
      confirmation_threshold: clampConfirmationThreshold(data.confirmation_threshold),
      include_degraded_in_downtime: data.include_degraded_in_downtime,
      is_hidden: data.is_hidden || "NO",
      monitor_settings_json: data.monitor_settings_json,
      created_at: this.knex.fn.now(),
      updated_at: this.knex.fn.now(),
      external_url: data.external_url,
    });
  }

  /**
   * Throws SqlDbTypeError like insertMonitor, except when the row is already an SQL monitor with the same `dbType`:
   * a monitor that an older version saved can still be paused, hidden and renamed. SqlCall refuses to run it.
   */
  async updateMonitor(data: MonitorRecord): Promise<number> {
    if (hasRefusedDbType(data)) {
      const stored: TypedMonitor | undefined = await this.knex("monitors").where({ id: data.id }).first();
      const isUnchanged = stored?.monitor_type === "SQL" && isDeepStrictEqual(dbTypeOf(stored), dbTypeOf(data));
      if (!isUnchanged) throw new SqlDbTypeError();
    }
    return await this.knex("monitors")
      .where({ id: data.id })
      .update({
        tag: data.tag,
        name: data.name,
        description: data.description,
        image: data.image,
        cron: data.cron,
        default_status: data.default_status,
        status: data.status,
        category_name: data.category_name,
        monitor_type: data.monitor_type,
        type_data: data.type_data,
        day_degraded_minimum_count: data.day_degraded_minimum_count,
        day_down_minimum_count: data.day_down_minimum_count,
        confirmation_threshold: clampConfirmationThreshold(data.confirmation_threshold),
        include_degraded_in_downtime: data.include_degraded_in_downtime,
        is_hidden: data.is_hidden,
        monitor_settings_json: data.monitor_settings_json,
        updated_at: this.knex.fn.now(),
        external_url: data.external_url,
      });
  }

  async updateMonitorTrigger(data: {
    id: number;
    down_trigger: string | null;
    degraded_trigger: string | null;
  }): Promise<number> {
    return await this.knex("monitors").where({ id: data.id }).update({
      down_trigger: data.down_trigger,
      degraded_trigger: data.degraded_trigger,
      updated_at: this.knex.fn.now(),
    });
  }

  async getMonitors(data: MonitorFilter): Promise<MonitorRecord[]> {
    let query = this.knex("monitors").whereRaw("1=1");
    if (!!data.status) {
      query = query.andWhere("status", data.status);
    }
    if (!!data.is_hidden) {
      query = query.andWhere("is_hidden", data.is_hidden);
    }
    if (data.category_name && data.category_name !== "All Categories") {
      query = query.andWhere("category_name", data.category_name);
    }
    if (!!data.id) {
      query = query.andWhere("id", data.id);
    }
    if (!!data.monitor_type) {
      query = query.andWhere("monitor_type", data.monitor_type);
    }
    if (!!data.tag) {
      query = query.andWhere("tag", data.tag);
    }
    if (!!data.tags) {
      query = query.andWhere((builder: KnexType.QueryBuilder) => {
        builder.whereIn("tag", data.tags as string[]);
      });
    }
    if (!!data.search) {
      const term = `%${data.search}%`;
      query = query.andWhere((builder: KnexType.QueryBuilder) => {
        builder.where("name", "like", term).orWhere("tag", "like", term);
      });
    }
    return await query.orderBy("id", "desc");
  }

  async getMonitorByTag(tag: string): Promise<MonitorRecord | undefined> {
    return await this.knex("monitors").where("tag", tag).first();
  }

  async deleteMonitorsByTag(tag: string): Promise<number> {
    return await this.knex("monitors").where("tag", tag).del();
  }
}
