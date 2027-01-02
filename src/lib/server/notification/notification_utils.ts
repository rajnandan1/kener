import type { MaintenanceEventRecordDetailed, MonitorAlertConfigRecord, MonitorAlertV2Record } from "../types/db";
import type { AlertVariableMap, SiteDataForNotification, SubscriptionVariableMap } from "./types.js";
import GC from "../../global-constants.js";
import type { SiteDataTransformed } from "../controllers/siteDataController.js";
import serverResolver from "../resolver.js";
import { GetNowTimestampUTC, parseDbTimestamp } from "../tool.js";
import { isValidTimezone } from "../../maintenanceOccurrences.js";

export function alertToVariables(
  config: MonitorAlertConfigRecord,
  alert: MonitorAlertV2Record,
  siteVars: SiteDataForNotification,
  monitorTag?: string,
): AlertVariableMap {
  const createdAtDate = parseDbTimestamp(alert.created_at);
  const effectiveMonitorTag = monitorTag || config.monitor_tag || "unknown";

  return {
    alert_id: alert.id,
    alert_name: effectiveMonitorTag,
    alert_for: config.alert_for,
    alert_value: config.alert_value,
    alert_status: alert.alert_status,
    alert_severity: config.severity,
    alert_message: config.alert_description || "",
    alert_source: GC.ALERT,
    alert_timestamp: createdAtDate.toISOString(),
    alert_cta_url: siteVars.site_url + "monitors/" + effectiveMonitorTag,
    alert_cta_text: "Open Alert Details",
    alert_incident_id: alert.incident_id ? alert.incident_id : undefined,
    alert_incident_url: alert.incident_id ? siteVars.site_url + "incidents/" + alert.incident_id : undefined,
    alert_failure_threshold: config.failure_threshold,
    alert_success_threshold: config.success_threshold,
    is_resolved: alert.alert_status === GC.RESOLVED,
    is_triggered: alert.alert_status === GC.TRIGGERED,
  };
}

export function siteDataToVariables(siteData: SiteDataTransformed): SiteDataForNotification {
  const siteURL = (siteData.siteURL || "").replace(/\/+$/, "");
  return {
    site_url: siteURL + serverResolver("/"),
    site_name: siteData.siteName || "",
    site_logo_url: siteURL + serverResolver(siteData.logo || ""),
    colors_up: siteData.colors.UP,
    colors_down: siteData.colors.DOWN,
    colors_degraded: siteData.colors.DEGRADED,
    colors_maintenance: siteData.colors.MAINTENANCE,
  };
}

export interface MaintenanceFormatOptions {
  timezone?: string | null;
  locale?: string | null;
  now?: number;
}

const maintenanceEventFlags: Record<string, keyof SubscriptionVariableMap> = {
  created: "is_maintenance_created",
  starting_soon: "is_maintenance_reminder",
  ongoing: "is_maintenance_started",
  completed: "is_maintenance_completed",
  cancelled: "is_maintenance_cancelled",
};

export function resolveMaintenanceTimezone(timezone: unknown): string {
  return typeof timezone === "string" && timezone !== "" && isValidTimezone(timezone) ? timezone : "UTC";
}

export function resolveMaintenanceLocale(locale: unknown): string {
  if (typeof locale !== "string" || locale === "") return "en-US";
  // Kener names its Danish locale file dk, but the language tag that Intl knows is da.
  const tag = locale === "dk" ? "da" : locale;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([tag]).length > 0 ? tag : "en-US";
  } catch {
    return "en-US";
  }
}

export function formatMaintenanceTime(timestamp: number, timezone?: string | null, locale?: string | null): string {
  const timeZone = resolveMaintenanceTimezone(timezone);
  const format = new Intl.DateTimeFormat(resolveMaintenanceLocale(locale), {
    timeZone,
    dateStyle: "medium",
    timeStyle: "medium",
  });
  const date = new Date(timestamp * 1000);
  const formatted = `${format.format(date)} ${timeZone}`;
  if (timeZone === "UTC") return formatted;
  const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" })
    .formatToParts(date)
    .find((part) => part.type === "timeZoneName")?.value;
  return offset ? `${formatted} (${offset.replace(/^GMT/, "UTC")})` : formatted;
}

export function maintenanceFormatOptions(siteData: SiteDataTransformed): MaintenanceFormatOptions {
  return {
    timezone: siteData.globalMaintenanceNotificationSettings?.timezone,
    locale: siteData.i18n?.defaultLocale,
  };
}

function formatMaintenanceMarkdown(
  monitorNames: string,
  event: MaintenanceEventRecordDetailed,
  statusMessage: string,
  timezone: string,
): string {
  // Pin to UTC: the server timezone is not the reader's, so say which zone the time is in.
  // Intl with timeZone:"UTC" ignores the host zone, so it is correct even on a DST server
  // (formatInTimeZone goes through host-local date setters and can shift the spring-forward hour).
  const fmt = (ts: number) => formatMaintenanceTime(ts, timezone, "en-US");
  let update = `Maintenance **${event.title}** ${statusMessage}\n\n`;
  if (!!event.description) {
    update = update + `${event.description}\n\n`;
  }

  update = update + `| Setting | Value |\n`;
  update = update + `| :--- | :--- |\n`;
  update = update + `| **Monitors** | ${monitorNames} |\n`;
  update = update + `| **Start Time** | ${fmt(event.start_date_time)} |\n`;
  update = update + `| **End Time** | ${fmt(event.end_date_time)} |\n`;
  return update;
}

export type MaintenanceDetailsVariables = Required<
  Pick<
    SubscriptionVariableMap,
    | "maintenance_title"
    | "maintenance_description"
    | "maintenance_monitors"
    | "maintenance_start"
    | "maintenance_end"
    | "maintenance_timezone"
  >
>;

export function maintenanceDetailsToVariables(
  event: Pick<MaintenanceEventRecordDetailed, "title" | "description" | "start_date_time" | "end_date_time">,
  monitorNames: string,
  options: MaintenanceFormatOptions = {},
): MaintenanceDetailsVariables {
  const timezone = resolveMaintenanceTimezone(options.timezone);
  return {
    maintenance_title: event.title,
    maintenance_description: event.description || "",
    maintenance_monitors: monitorNames,
    maintenance_start: formatMaintenanceTime(event.start_date_time, timezone, options.locale),
    maintenance_end: formatMaintenanceTime(event.end_date_time, timezone, options.locale),
    maintenance_timezone: timezone,
  };
}

export function maintenanceToVariables(
  event: MaintenanceEventRecordDetailed,
  monitorNames: string,
  statusMessage: string,
  updateIdSuffix: string,
  subjectPrefix: string,
  siteUrl: string = "",
  options: MaintenanceFormatOptions = {},
): SubscriptionVariableMap {
  const details = maintenanceDetailsToVariables(event, monitorNames, options);
  const template = formatMaintenanceMarkdown(monitorNames, event, statusMessage, details.maintenance_timezone);
  const variables: SubscriptionVariableMap = {
    title: `${subjectPrefix}: ${event.title}`,
    event_type: "maintenances",
    cta_url: siteUrl + "maintenances/" + event.id,
    cta_text: "View Maintenance Details",
    update_id: `maintenance_${event.id}_${updateIdSuffix}`,
    update_subject: `${subjectPrefix}: ${event.title}`,
    update_text: template,
    is_maintenance: true,
    ...details,
  };
  const flag = maintenanceEventFlags[updateIdSuffix];
  if (flag) {
    Object.assign(variables, { [flag]: true });
  }
  if (updateIdSuffix === "starting_soon") {
    const now = options.now ?? GetNowTimestampUTC();
    variables.maintenance_starts_in_minutes = Math.max(0, Math.round((event.start_date_time - now) / 60));
  }
  return variables;
}

/**
 * Error text for a failed send. A failed fetch() throws TypeError("fetch failed") and buries
 * the real reason under `cause` (undici nests it two deep for a refused proxy tunnel:
 * "Request was cancelled." -> "Proxy response (403) !== 200 when HTTP Tunneling"). Without
 * this the trigger test only ever says "fetch failed".
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  let innermost = "";
  for (let c: unknown = error.cause; c !== undefined && c !== null; c = c instanceof Error ? c.cause : undefined) {
    if (c instanceof Error) innermost = c.message;
    else if (typeof c === "string") innermost = c;
  }
  return innermost && innermost !== error.message ? `${error.message}: ${innermost}` : error.message;
}
