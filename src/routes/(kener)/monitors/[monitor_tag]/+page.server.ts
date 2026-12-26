import type { PageServerLoad } from "./$types";
import { error } from "@sveltejs/kit";
import db from "$lib/server/db/db";
import { SplitGroupMembers } from "$lib/server/groupMembers";
import {
  GetOngoingIncidentsForMonitorList,
  GetResolvedIncidentsForMonitorList,
  GetOngoingMaintenanceEventsForMonitorList,
  GetPastMaintenanceEventsForMonitorList,
  GetUpcomingMaintenanceEventsForMonitorList,
} from "$lib/server/controllers/dashboardController.js";
import type { TimestampStatusCount } from "$lib/server/types/db";
import { GetNowTimestampUTC, UptimeCalculator } from "$lib/server/tool";
import GC from "$lib/global-constants.js";
import {
  GetStatusColor,
  GetStatusSummary,
  ParseLatency,
  ResolveGroupMemberDisplay,
  ResolveSslExpiresAtMs,
} from "$lib/clientTools";
import { AttachSslCacheFields, GetMonitors, GetMonitorsParsed } from "$lib/server/controllers/monitorsController";
import type { GroupMemberDisplay, GroupMonitorTypeData } from "$lib/server/types/monitor";

export const load: PageServerLoad = async ({ params, parent }) => {
  const { monitor_tag } = params;
  const parentData = await parent();
  const is_hidden = parentData.canSeeHiddenMonitors ? undefined : "NO";
  const monitors = await GetMonitorsParsed({ tag: monitor_tag, status: "ACTIVE", is_hidden });
  const monitor = monitors[0];
  if (!monitor) {
    throw error(404, { message: "Monitor not found" });
  }

  const monitorTags = [monitor_tag];

  const eventSettings = parentData.eventDisplaySettings;
  const showInlineEvents = eventSettings.showInlineEvents === true;
  const [ongoingIncidents, ongoingMaintenances, upcomingMaintenances] = await Promise.all([
    showInlineEvents && eventSettings.incidents.enabled && eventSettings.incidents.ongoing.show
      ? GetOngoingIncidentsForMonitorList(monitorTags)
      : Promise.resolve([]),
    showInlineEvents && eventSettings.maintenances.enabled && eventSettings.maintenances.ongoing.show
      ? GetOngoingMaintenanceEventsForMonitorList(monitorTags)
      : Promise.resolve([]),
    showInlineEvents && eventSettings.maintenances.enabled && eventSettings.maintenances.upcoming.show
      ? GetUpcomingMaintenanceEventsForMonitorList(
          monitorTags,
          eventSettings.maintenances.upcoming.maxCount,
          eventSettings.maintenances.upcoming.daysInFuture,
        )
      : Promise.resolve([]),
  ]);

  //last known status
  const lastStatus = await db.getLatestMonitoringData(monitor.tag);
  const sslStatus = monitor.monitor_type === "SSL" ? await AttachSslCacheFields(lastStatus) : null;
  //use uptime calculator tool to parse
  let item: TimestampStatusCount = {
    ts: lastStatus ? lastStatus.timestamp : GetNowTimestampUTC(),
    countOfUp: lastStatus && lastStatus.status === GC.UP ? 1 : 0,
    countOfDown: lastStatus && lastStatus.status === GC.DOWN ? 1 : 0,
    countOfDegraded: lastStatus && lastStatus.status === GC.DEGRADED ? 1 : 0,
    countOfMaintenance: lastStatus && lastStatus.status === GC.MAINTENANCE ? 1 : 0,
    avgLatency: lastStatus && lastStatus.latency ? lastStatus.latency : 0,
    latencyCount: lastStatus && lastStatus.latency ? 1 : 0,
    maxLatency: lastStatus && lastStatus.latency ? lastStatus.latency : 0,
    minLatency: lastStatus && lastStatus.latency ? lastStatus.latency : 0,
  };

  //get status summary
  let extendedTags: string[] = [];
  let groupHiddenCount = 0;
  let groupMemberDisplay: GroupMemberDisplay | undefined;
  if (monitor.monitor_type === "GROUP") {
    const groupData = monitor.type_data as GroupMonitorTypeData;
    // The API accepts a member without a tag, which the database query cannot bind.
    const memberTags = groupData.monitors.map((m) => m.tag).filter(Boolean);
    // A viewer who cannot see hidden monitors gets the count of hidden members, never their tags.
    const hiddenTags =
      parentData.canSeeHiddenMonitors || memberTags.length === 0
        ? new Set<string>()
        : new Set((await GetMonitors({ tags: memberTags, is_hidden: "YES" })).map((m) => m.tag));
    const { membersByTag, hiddenCountByTag } = SplitGroupMembers({ [monitor_tag]: memberTags }, hiddenTags);
    extendedTags = membersByTag[monitor_tag];
    groupHiddenCount = hiddenCountByTag[monitor_tag] || 0;
    groupMemberDisplay = ResolveGroupMemberDisplay(groupData.memberDisplay);
  }

  let maxDays: number = parentData.isMobile
    ? GC.DEFAULT_STATUS_HISTORY_DAYS_MOBILE
    : GC.DEFAULT_STATUS_HISTORY_DAYS_DESKTOP;
  if (monitor.monitor_settings_json?.monitor_status_history_days) {
    maxDays = parentData.isMobile
      ? monitor.monitor_settings_json.monitor_status_history_days.mobile || GC.DEFAULT_STATUS_HISTORY_DAYS_MOBILE
      : monitor.monitor_settings_json.monitor_status_history_days.desktop || GC.DEFAULT_STATUS_HISTORY_DAYS_DESKTOP;
  }
  return {
    ...{
      monitorTag: monitor_tag,
      monitorName: monitor.name,
      monitorImage: monitor.image,
      monitorDescription: monitor.description,
      monitorId: monitor.id,
      monitorLastStatus: GetStatusSummary(item),
      textClass: GetStatusColor(item),
      monitorLastStatusTimestamp: item.ts,
      monitorLastLatency: ParseLatency(item.avgLatency),
      monitorType: monitor.monitor_type,
      monitorSslExpiresAt: ResolveSslExpiresAtMs(sslStatus),
      monitorSslTrusted: sslStatus?.cert_trusted ?? null,
      monitorIssuerCn: sslStatus?.issuer_cn ?? null,
      monitorIssuerO: sslStatus?.issuer_o ?? null,
      ongoingIncidents,
      ongoingMaintenances,
      upcomingMaintenances,
      externalUrl: monitor.external_url,
      extendedTags,
      groupHiddenCount,
      groupMemberDisplay,
      maxDays,
      monitorSharingOptions: {
        showShareBadgeMonitor: monitor.monitor_settings_json?.sharing_options?.showShareBadgeMonitor ?? true,
        showShareEmbedMonitor: monitor.monitor_settings_json?.sharing_options?.showShareEmbedMonitor ?? true,
      },
    },
  };
};
