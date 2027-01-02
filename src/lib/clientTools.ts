import type { MonitorValueDisplay, TimestampStatusCount } from "$lib/server/types/db";
import type { GroupMemberDisplay } from "$lib/server/types/monitor";
import GC, { PAGE_STATUS_MESSAGES } from "$lib/global-constants";
import type { StatusType } from "$lib/types/status";
import type { EventDisplaySettings, EventListPlacement } from "$lib/types/site";
import type { PageSettingsLatencyDisplay } from "$lib/types/api";

function ParseLatency(latencyMs: number): string {
  if (!!!latencyMs) {
    return "";
  }
  if (latencyMs < 1000) {
    return `${Math.round(latencyMs)}ms`;
  } else if (latencyMs < 60000) {
    return `${(latencyMs / 1000).toFixed(2)}s`;
  } else if (latencyMs < 3600000) {
    return `${(latencyMs / 60000).toFixed(2)}m`;
  } else {
    return `${(latencyMs / 3600000).toFixed(2)}h`;
  }
}

/**
 * A monitor's value display, or null when it has none. Takes monitor_settings_json as an object or as the
 * JSON string on a MonitorRecord, in any shape. It copies only the three display fields, so public
 * responses can carry the result.
 */
function ResolveMonitorValueDisplay(monitorSettings: unknown): MonitorValueDisplay | null {
  let settings = monitorSettings;
  if (typeof settings === "string") {
    try {
      settings = JSON.parse(settings);
    } catch {
      return null;
    }
  }
  const raw = (settings as { value_display?: Record<string, unknown> } | null | undefined)?.value_display;
  // A control character, such as U+0000, would make the SVG badge invalid XML
  const text = (value: unknown) =>
    typeof value === "string" && !/\p{Cc}/u.test(value.trim()) ? value.trim() : undefined;
  const unit = text(raw?.unit);
  const label = text(raw?.label) ?? "";
  const decimals = raw?.decimals;

  const display: MonitorValueDisplay = {};
  if (unit !== undefined && unit.length <= 16) display.unit = unit;
  // Decimals formats a number only, and without a unit the value is a time
  if (
    display.unit !== undefined &&
    typeof decimals === "number" &&
    Number.isInteger(decimals) &&
    decimals >= 0 &&
    decimals <= 6
  ) {
    display.decimals = decimals;
  }
  if (label && label.length <= 64) display.label = label;
  return Object.keys(display).length > 0 ? display : null;
}

/** A monitor's value as text: a duration without `display.unit`, else the number and that unit. */
function FormatMonitorValue(value: number, display: MonitorValueDisplay | null | undefined): string {
  if (display?.unit === undefined) return ParseLatency(value);
  if (!Number.isFinite(value)) return "";
  // Without decimals: at most 2, and Number() drops the trailing zeros.
  let text = display.decimals === undefined ? String(Number(value.toFixed(2))) : value.toFixed(display.decimals);
  if (Number(text) === 0) text = text.replace("-", "");
  return display.unit ? `${text} ${display.unit}` : text;
}

/**
 * Whether a public view shows a stored value. With `display.unit` every number is a reading. Without it the value is
 * a time, and 0 or less stays hidden. null is a check without a reading.
 */
function IsReading(value: number | null | undefined, display: MonitorValueDisplay | null | undefined): value is number {
  return typeof value === "number" && (display?.unit !== undefined || value > 0);
}

/** A chart's y range: it includes 0 and every value. Only zeros still give a range. */
function ValueDomain(values: number[]): [number, number] {
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  return [min, max > min ? max : 1];
}

/**
 * The value stored under `key` in `record`, or `undefined` when `record` has
 * no own property of that name. A plain `record[key]` returns inherited members
 * such as `Object.prototype.constructor` for a tag named `constructor`.
 */
function OwnValue<T>(record: Partial<Record<string, T>> | null | undefined, key: string): T | undefined {
  return record != null && Object.hasOwn(record, key) ? record[key] : undefined;
}

function ResolveGroupMemberDisplay(value: unknown): GroupMemberDisplay {
  return value === "INLINE" ? "INLINE" : "DRAWER";
}

/** Which values a monitor row shows. A missing or wrong-typed flag takes its default: the average only. */
function ResolveMonitorLatencyDisplay(value: unknown): PageSettingsLatencyDisplay {
  const stored = (value ?? {}) as Record<string, unknown>;
  const flag = (key: keyof PageSettingsLatencyDisplay, fallback: boolean) => {
    const on = stored[key];
    return typeof on === "boolean" ? on : fallback;
  };
  return { current: flag("current", false), avg: flag("avg", true), min: flag("min", false), max: flag("max", false) };
}

/** The labelled values of a monitor row, in display order. A value that is off or empty is left out. */
function BuildLatencyDisplay(
  display: PageSettingsLatencyDisplay,
  values: Record<keyof PageSettingsLatencyDisplay, string>,
  labels: Record<keyof PageSettingsLatencyDisplay, string>,
): { label: string; value: string }[] {
  return (["current", "avg", "min", "max"] as const)
    .filter((key) => display[key] && values[key])
    .map((key) => ({ label: labels[key], value: values[key] }));
}

function ResolveSslExpiresAtMs(latestData: { expiry_at?: string | null } | null | undefined): number | null {
  const parsed = latestData?.expiry_at ? Date.parse(latestData.expiry_at) : NaN;
  return Number.isNaN(parsed) ? null : parsed;
}

type SslSecurityState = "secured" | "insecure" | "unknown";

function GetSslSecurityState(
  expiresAtMs: number | null | undefined,
  nowMs: number = Date.now(),
  trusted: boolean | null | undefined = true,
): SslSecurityState {
  if (typeof expiresAtMs !== "number") return "unknown";
  return trusted === false || expiresAtMs <= nowMs ? "insecure" : "secured";
}

function SslSecurityLabelKey(state: SslSecurityState): "SECURED" | "INSECURE" | "UNKNOWN" {
  if (state === "insecure") return "INSECURE";
  if (state === "secured") return "SECURED";
  return "UNKNOWN";
}

function SslSecurityTextClass(state: SslSecurityState): string {
  if (state === "insecure") return "text-down";
  if (state === "secured") return "text-up";
  return "text-muted-foreground";
}

function FormatSslRemaining(expiresAtMs: number | null | undefined, nowMs: number = Date.now()): string {
  if (typeof expiresAtMs !== "number") return "";
  const remainingMs = Math.max(0, expiresAtMs - nowMs);
  if (remainingMs >= 86400000) return `${(remainingMs / 86400000).toFixed(1)}d`;
  return `${(remainingMs / 3600000).toFixed(1)}h`;
}

function siteDataExtractFromDb(data: Record<string, unknown>, obj: Record<string, unknown>): Record<string, unknown> {
  let requestedObject: Record<string, unknown> = { ...obj };
  for (const key in requestedObject) {
    if (Object.prototype.hasOwnProperty.call(requestedObject, key)) {
      const element = data[key];
      if (data[key]) {
        requestedObject[key] = data[key];
      }
    }
  }
  //remove any keys that are still null or empty
  for (const key in requestedObject) {
    if (Object.prototype.hasOwnProperty.call(requestedObject, key)) {
      const element = requestedObject[key];
      if (element === null || element === "") {
        delete requestedObject[key];
      }
    }
  }
  return requestedObject;
}

const AllRecordTypes = {
  A: 1,
  NS: 2,
  MD: 3,
  MF: 4,
  CNAME: 5,
  SOA: 6,
  MB: 7,
  MG: 8,
  MR: 9,
  NULL: 10,
  WKS: 11,
  PTR: 12,
  HINFO: 13,
  MINFO: 14,
  MX: 15,
  TXT: 16,
  RP: 17,
  AFSDB: 18,
  X25: 19,
  ISDN: 20,
  RT: 21,
  NSAP: 22,
  NSAP_PTR: 23,
  SIG: 24,
  KEY: 25,
  PX: 26,
  GPOS: 27,
  AAAA: 28,
  LOC: 29,
  NXT: 30,
  EID: 31,
  NIMLOC: 32,
  SRV: 33,
  ATMA: 34,
  NAPTR: 35,
  KX: 36,
  CERT: 37,
  A6: 38,
  DNAME: 39,
  SINK: 40,
  OPT: 41,
  APL: 42,
  DS: 43,
  SSHFP: 44,
  IPSECKEY: 45,
  RRSIG: 46,
  NSEC: 47,
  DNSKEY: 48,
  DHCID: 49,
  NSEC3: 50,
  NSEC3PARAM: 51,
  TLSA: 52,
  SMIMEA: 53,
  HIP: 55,
  NINFO: 56,
  RKEY: 57,
  TALINK: 58,
  CDS: 59,
  CDNSKEY: 60,
  OPENPGPKEY: 61,
  CSYNC: 62,
  SPF: 99,
  UINFO: 100,
  UID: 101,
  GID: 102,
  UNSPEC: 103,
  NID: 104,
  L32: 105,
  L64: 106,
  LP: 107,
  EUI48: 108,
  EUI64: 109,
  TKEY: 249,
  TSIG: 250,
  IXFR: 251,
  AXFR: 252,
  MAILB: 253,
  MAILA: 254,
  ANY: 255,
};
const ValidateIpAddress = function (input: string): "IP4" | "IP6" | "DOMAIN" | "Invalid" {
  // Check if input is a dotted-quad IPv4 address with each octet in 0-255.
  const ipv4Regex = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  if (ipv4Regex.test(input)) {
    return "IP4";
  }

  // Improved IPv6 regex that better handles compressed notation
  const ipv6Regex =
    /^(?:(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|(?:[0-9a-fA-F]{1,4}:){0,7}:|(?:[0-9a-fA-F]{1,4}:){1,7}:|(?:[0-9a-fA-F]{1,4}:){6}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])|:(?:(?::[0-9a-fA-F]{1,4}){1,7}|:)|(?:[0-9a-fA-F]{1,4}:){1,7}(?::|:[0-9a-fA-F]{1,4})|(?:[0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|(?:[0-9a-fA-F]{1,4}:){1,5}(?::[0-9a-fA-F]{1,4}){1,2}|(?:[0-9a-fA-F]{1,4}:){1,4}(?::[0-9a-fA-F]{1,4}){1,3}|(?:[0-9a-fA-F]{1,4}:){1,3}(?::[0-9a-fA-F]{1,4}){1,4}|(?:[0-9a-fA-F]{1,4}:){1,2}(?::[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:(?:(?::[0-9a-fA-F]{1,4}){1,6})|:(?:(?::[0-9a-fA-F]{1,4}){1,7}|:))$/;
  if (ipv6Regex.test(input)) {
    return "IP6";
  }

  // Check if input is a valid domain name with an optional port
  const domainRegex = /^[a-zA-Z0-9]+([\-\.]{1}[a-zA-Z0-9]+)*\.[a-zA-Z]{2,}$/;
  if (domainRegex.test(input)) {
    return "DOMAIN";
  }

  // If none of the above conditions match, the input is invalid
  return "Invalid";
};

function IsValidHost(domain: string): boolean {
  // Labels can hold hyphens in a row, and a Punycode top-level label starts with xn--. Each repeat starts with a
  // separator, so the pattern matches a text in one way only and cannot backtrack for long.
  const regex = /^[a-z0-9]+((-+|\.)[a-z0-9]+)*\.([a-z]{2,}|xn--[a-z0-9]+(-+[a-z0-9]+)*)$/i;
  return regex.test(domain);
}
function IsValidNameServer(nameServer: string): boolean {
  // Validate a dotted-quad IPv4 nameserver (e.g. 8.8.8.8) through the shared
  // validator so octet range-checking stays consistent with the rest of the app.
  return ValidateIpAddress(nameServer.trim()) === "IP4";
}
function IsValidDnsResolver(resolver: string): boolean {
  const normalizedResolver = resolver.trim();
  // Route IP inputs through the shared validator so the IPv4 grammar (octet
  // range, no zero-padded forms) stays consistent with the rest of the app.
  const ipType = ValidateIpAddress(normalizedResolver);
  if (ipType === "IP4" || ipType === "IP6") {
    return true;
  }
  return IsValidHost(normalizedResolver);
}
const IsValidURL = function (url: string): boolean {
  return /^(http|https):\/\/[^ "]+$/.test(url);
};
function ValidateCronExpression(cronExp: string): { isValid: boolean; message: string } {
  // Check if expression is provided and is a string
  if (!cronExp || typeof cronExp !== "string") {
    return { isValid: false, message: "Cron expression must be a non-empty string" };
  }

  // Split the expression into its components
  const fields = cronExp.trim().split(/\s+/);

  // Standard cron should have 5 or 6 fields
  // minute hour day-of-month month day-of-week [year]
  if (fields.length < 5 || fields.length > 6) {
    return {
      isValid: false,
      message: "Cron expression must have 5 or 6 fields",
    };
  }

  // Define field constraints
  const fieldConstraints = [
    { name: "minute", min: 0, max: 59 },
    { name: "hour", min: 0, max: 23 },
    { name: "day", min: 1, max: 31 },
    { name: "month", min: 1, max: 12 },
    { name: "weekday", min: 0, max: 6 },
    { name: "year", min: 1970, max: 2099 }, // Optional field
  ];

  // Valid characters in cron expressions
  const validChars = /^[\d/*,\-]+$/;

  // Validate each field
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    const constraint = fieldConstraints[i];

    // Check for valid characters
    if (!validChars.test(field)) {
      return {
        isValid: false,
        message: `Invalid characters in ${constraint.name} field`,
      };
    }

    // Handle special characters
    if (field === "*") {
      continue; // Asterisk is valid for all fields
    }

    // Handle lists (comma-separated values)
    if (field.includes(",")) {
      const values = field.split(",");
      for (const value of values) {
        if (!isValidRange(value, constraint.min, constraint.max)) {
          return {
            isValid: false,
            message: `Invalid value in ${constraint.name} field: ${value}`,
          };
        }
      }
      continue;
    }

    // Handle ranges (with hyphens)
    if (field.includes("-")) {
      const [start, end] = field.split("-").map(Number);
      if (start == null || end == null || start < constraint.min || end > constraint.max || start > end) {
        return {
          isValid: false,
          message: `Invalid range in ${constraint.name} field: ${field}`,
        };
      }
      continue;
    }

    // Handle steps (with forward slash)
    if (field.includes("/")) {
      const [range, step] = field.split("/");
      if (range !== "*" && !isValidRange(range, constraint.min, constraint.max)) {
        return {
          isValid: false,
          message: `Invalid range in ${constraint.name} field: ${range}`,
        };
      }
      if (!isValidRange(step, 1, constraint.max)) {
        return {
          isValid: false,
          message: `Invalid step value in ${constraint.name} field: ${step}`,
        };
      }
      continue;
    }

    // Handle plain numbers
    if (!isValidRange(field, constraint.min, constraint.max)) {
      return {
        isValid: false,
        message: `Invalid value in ${constraint.name} field: ${field}`,
      };
    }
  }

  return { isValid: true, message: "Valid cron expression" };
}

function isValidRange(value: string | number, min: number, max: number): boolean {
  const num = Number(value);
  return !isNaN(num) && num >= min && num <= max;
}
function IsValidPort(port: number | string): boolean {
  // Number() alone reads "443.5", "0x1bb" and "4.43e2" as ports in range.
  // A port is a whole number, written in decimal when it arrives as text.
  const value = typeof port === "string" ? (/^\d+$/.test(port.trim()) ? Number(port.trim()) : NaN) : port;
  return Number.isInteger(value) && value >= 1 && value <= 65535;
}

export interface MonitorItem {
  id: number;
  tag: string;
  name: string;
  description: string | null;
  monitor_type: string | null;
  image: string | null;
  category_name: string | null;
  day_degraded_minimum_count: number | null;
  day_down_minimum_count: number | null;
  include_degraded_in_downtime: string;
  [key: string]: unknown;
}

function SortMonitor(monitorSort: number[] | undefined, resp: MonitorItem[]): MonitorItem[] {
  let monitors: MonitorItem[] = [];
  if (!!monitorSort && monitorSort.length > 0) {
    monitors = monitorSort
      .map((id: number) => resp.find((m: MonitorItem) => m.id == id))
      .filter((m): m is MonitorItem => !!m);
    //append any new monitors
    monitors = [...monitors, ...resp.filter((m: MonitorItem) => !monitorSort.includes(m.id))];
  } else {
    monitors = resp;
  }
  return monitors;
}
//js function to generate 32 character random string
function RandomString(length: number): string {
  const chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let result = "";
  for (let i = length; i > 0; --i) result += chars[Math.floor(Math.random() * chars.length)];
  return result;
}

interface GameItem {
  id: string;
  [key: string]: unknown;
}

/**
 * Retreive game's data from its id.
 * @param {string} id Id
 * @return Returns game's data if found, undefined instead.
 */
function GetGameFromId(list: GameItem[], id: string): GameItem | undefined {
  return list.find((game: GameItem) => game.id === id);
}
type StatusCounts = Pick<TimestampStatusCount, "countOfUp" | "countOfDown" | "countOfDegraded" | "countOfMaintenance">;

// Canonical Overall Status collapse: the worst state wins, and maintenance
// never masks an active problem. See docs/adr/0007-problem-first-overall-status.md.
function CollapseStatusCounts(counts: StatusCounts): StatusType {
  const total = counts.countOfUp + counts.countOfDown + counts.countOfDegraded + counts.countOfMaintenance;
  if (total === 0) return GC.NO_DATA;
  if (counts.countOfDown > 0) return GC.DOWN;
  if (counts.countOfDegraded > 0) return GC.DEGRADED;
  if (counts.countOfMaintenance > 0) return GC.MAINTENANCE;
  return GC.UP;
}

function GetStatusSummary(item: TimestampStatusCount): string {
  const total = item.countOfUp + item.countOfDown + item.countOfDegraded + item.countOfMaintenance;

  switch (CollapseStatusCounts(item)) {
    case GC.DOWN:
      return (item.countOfDown / total) * 100 >= 75
        ? PAGE_STATUS_MESSAGES.MAJOR_OUTAGE
        : PAGE_STATUS_MESSAGES.PARTIAL_OUTAGE;
    case GC.DEGRADED:
      return (item.countOfDegraded / total) * 100 >= 75
        ? PAGE_STATUS_MESSAGES.DEGRADED_PERFORMANCE
        : PAGE_STATUS_MESSAGES.PARTIAL_DEGRADED;
    case GC.MAINTENANCE:
      return PAGE_STATUS_MESSAGES.UNDER_MAINTENANCE;
    case GC.UP:
      return PAGE_STATUS_MESSAGES.ALL_OPERATIONAL;
    default:
      return PAGE_STATUS_MESSAGES.NO_DATA;
  }
}

function GetStatusColor(item: TimestampStatusCount): string {
  switch (CollapseStatusCounts(item)) {
    case GC.DOWN:
      return "text-down";
    case GC.DEGRADED:
      return "text-degraded";
    case GC.MAINTENANCE:
      return "text-maintenance";
    case GC.UP:
      return "text-up";
    default:
      return "text-muted-foreground";
  }
}

function GetStatusBgColor(item: TimestampStatusCount): string {
  let textColor = GetStatusColor(item);
  return textColor.replace("text-", "bg-");
}
// Get initials from monitor name for avatar fallback
function GetInitials(name: string): string {
  return name
    .split(" ")
    .map((word) => word[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}
// Short label for a monitor's Service URL link: host and path, no scheme or trailing slash
function FormatServiceUrl(value: string): string {
  try {
    const url = new URL(value);
    return url.host + url.pathname.replace(/\/$/, "");
  } catch {
    return value;
  }
}
const EVENT_LIST_PLACEMENTS: EventListPlacement[] = ["button", "aside", "hidden"];

function ResolveEventListPlacement(settings: Partial<EventDisplaySettings> | null | undefined): EventListPlacement {
  const placement = settings?.eventListPlacement;
  if (placement && EVENT_LIST_PLACEMENTS.includes(placement)) return placement;
  // Settings saved before eventListPlacement existed put the list in the aside when showInlineEvents was on.
  return settings?.showInlineEvents === true ? "aside" : "button";
}
export {
  OwnValue,
  AllRecordTypes,
  ValidateIpAddress,
  IsValidHost,
  IsValidNameServer,
  IsValidDnsResolver,
  IsValidURL,
  IsValidPort,
  CollapseStatusCounts,
  GetStatusSummary,
  GetStatusColor,
  GetStatusBgColor,
  ParseLatency,
  ResolveMonitorValueDisplay,
  FormatMonitorValue,
  IsReading,
  ValueDomain,
  ResolveGroupMemberDisplay,
  ResolveMonitorLatencyDisplay,
  BuildLatencyDisplay,
  ResolveSslExpiresAtMs,
  GetSslSecurityState,
  SslSecurityLabelKey,
  SslSecurityTextClass,
  FormatSslRemaining,
  GetInitials,
  FormatServiceUrl,
  ResolveEventListPlacement,
};
