import db from "$lib/server/db/db";
import GC from "$lib/global-constants";
import type { StatusType } from "$lib/types/status";
import type { MonitorRecord, MonitoringData, TimestampStatusCount } from "$lib/server/types/db";
import { UptimeCalculator, ValidateURL } from "$lib/server/tool";
import type { MonitorBarResponse } from "./get";
import { FormatMonitorValue, IsReading, ResolveMonitorValueDisplay, ResolveSslExpiresAtMs } from "$lib/clientTools";
import { AttachSslCacheFields } from "$lib/server/controllers/monitorsController";
import { localDayStarts } from "$lib/zonedClock";

interface ParsedMonitorSettings {
  uptime_formula_numerator?: string;
  uptime_formula_denominator?: string;
}

const parseMonitorSettings = (value: string | null): ParsedMonitorSettings => {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as ParsedMonitorSettings;
    return parsed || {};
  } catch {
    return {};
  }
};

/**
 * Parses an integer query param, falling back when it is missing or not a whole
 * integer (e.g. "NaN", "30abc", "1.5").
 *
 * Digit strings too large for an exact integer ("9".repeat(21)) also fall back:
 * they survive the pattern but `parseInt` returns 1e21, and `days` is used as a
 * loop bound in `fillMissingUptimeData`.
 */
export const parseIntParam = (value: string | null, fallback: number): number => {
  const trimmed = value?.trim();
  if (!trimmed || !/^[+-]?\d+$/.test(trimmed)) return fallback;
  const parsed = parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : fallback;
};

/** The start of each daily bar, then the end of the last one: local days, or 24-hour steps when Intl cannot resolve `timezone`. */
export const getDayStarts = (days: number, endOfDayTodayAtTz: number, timezone: string | null): number[] => {
  try {
    // The visitor sends this name in any letter case, and the formatter caches keep one entry per spelling.
    const { timeZone } = new Intl.DateTimeFormat("en-US", { timeZone: String(timezone) }).resolvedOptions();
    return localDayStarts(timeZone, endOfDayTodayAtTz - 1, days);
  } catch {
    return Array.from({ length: days + 1 }, (_, day) => endOfDayTodayAtTz - (days - day) * 86400);
  }
};

/** Calls `query` once per run of days with the same length, because one query can only count equal intervals. */
export const queryByDay = async <T>(
  dayStarts: number[],
  query: (start: number, dayLength: number, days: number) => Promise<T[]>,
): Promise<T[]> => {
  const runs: { start: number; dayLength: number; days: number }[] = [];
  for (const [day, start] of dayStarts.slice(0, -1).entries()) {
    const dayLength = dayStarts[day + 1] - start;
    const run = runs.at(-1);
    if (run?.dayLength === dayLength) run.days++;
    else runs.push({ start, dayLength, days: 1 });
  }
  return (await Promise.all(runs.map((run) => query(run.start, run.dayLength, run.days)))).flat();
};

const fillMissingUptimeData = (rawUptimeData: TimestampStatusCount[], dayStarts: number[]): TimestampStatusCount[] => {
  const uptimeData: TimestampStatusCount[] = [];
  const uptimeDataMap = new Map(rawUptimeData.map((d) => [d.ts, d]));

  for (const ts of dayStarts.slice(0, -1)) {
    const data = uptimeDataMap.get(ts);
    if (data) {
      uptimeData.push(data);
    } else {
      uptimeData.push({
        ts,
        countOfUp: 0,
        countOfDown: 0,
        countOfDegraded: 0,
        countOfMaintenance: 0,
        avgLatency: 0,
        latencyCount: 0,
        maxLatency: 0,
        minLatency: 0,
      });
    }
  }

  return uptimeData;
};

export const buildMonitorBarResponse = async (
  monitor: MonitorRecord,
  dayStarts: number[],
): Promise<MonitorBarResponse> => {
  const [rawUptimeData, latestData] = await Promise.all([
    queryByDay(dayStarts, (start, dayLength, days) =>
      db.getStatusCountsByInterval(monitor.tag, start, dayLength, days),
    ),
    db.getLatestMonitoringData(monitor.tag),
  ]);
  const latest = monitor.monitor_type === "SSL" ? await AttachSslCacheFields(latestData) : latestData;

  return buildMonitorBarResponseFromRawData(
    monitor,
    rawUptimeData,
    dayStarts,
    (latest?.status as StatusType) || GC.NO_DATA,
    latest,
  );
};

/**
 * Returns the Service URL for a public link, or null. Only absolute http and https URLs are linked.
 * A user name and password are removed, because every visitor receives this value.
 */
export const publicServiceUrl = (value: string | null | undefined): string | null => {
  if (!value || !ValidateURL(value)) return null;
  const url = new URL(value);
  url.username = "";
  url.password = "";
  return url.href;
};

export const buildMonitorBarResponseFromRawData = (
  monitor: MonitorRecord,
  rawUptimeData: TimestampStatusCount[],
  dayStarts: number[],
  latestStatus?: StatusType,
  latestData?: MonitoringData | null,
): MonitorBarResponse => {
  const isSsl = monitor.monitor_type === "SSL";
  const monitorSettings = parseMonitorSettings(monitor.monitor_settings_json);
  const display = ResolveMonitorValueDisplay(monitor.monitor_settings_json);
  const uptimeCalculationResult = UptimeCalculator(
    rawUptimeData,
    monitorSettings.uptime_formula_numerator,
    monitorSettings.uptime_formula_denominator,
    display,
  );
  const current = latestData?.latency;

  return {
    name: monitor.name,
    description: monitor.description || "",
    image: monitor.image || null,
    externalUrl: publicServiceUrl(monitor.external_url),
    currentStatus: latestStatus || GC.NO_DATA,
    uptime: uptimeCalculationResult.uptime,
    uptimeData: fillMissingUptimeData(rawUptimeData, dayStarts),
    fromTimeStamp: dayStarts[0],
    toTimeStamp: dayStarts[dayStarts.length - 1] - 1,
    avgLatency: uptimeCalculationResult.avgLatency,
    maxLatency: uptimeCalculationResult.maxLatency,
    minLatency: uptimeCalculationResult.minLatency,
    currentLatency: IsReading(current, display) ? FormatMonitorValue(current, display) : "",
    monitorType: monitor.monitor_type,
    display,
    sslExpiresAt: isSsl ? ResolveSslExpiresAtMs(latestData) : null,
    sslTrusted: isSsl ? (latestData?.cert_trusted ?? null) : null,
    issuerCn: isSsl ? (latestData?.issuer_cn ?? null) : null,
    issuerO: isSsl ? (latestData?.issuer_o ?? null) : null,
  };
};
