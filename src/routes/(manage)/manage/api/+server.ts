import { json } from "@sveltejs/kit";
import { siteDataKeys } from "$lib/server/controllers/siteDataKeys.js";
import Service, { type MonitorWithType } from "$lib/server/services/service.js";
import { format } from "date-fns";
import db from "$lib/server/db/db";
import GC, { isMonitoringStatus } from "$lib/global-constants.js";
import { ResolveMonitorValueDisplay } from "$lib/clientTools";
import type { MonitoringStatus } from "$lib/types/status.js";
import {
  CreateUpdateMonitor,
  UpdateMonitoringData,
  InsertKeyValue,
  GetMonitors,
  CreateUpdateTrigger,
  GetAllTriggers,
  UpdateTriggerData,
  DeleteTrigger,
  GetIncidentByIDDashboard,
  GetMonitorsParsed,
  GetAllAPIKeys,
  GetAllSiteData,
  CreateNewAPIKey,
  UpdateApiKeyStatus,
  DeleteApiKey,
  GetIncidentsDashboard,
  CreateIncident,
  AddIncidentMonitor,
  RemoveIncidentMonitor,
  GetIncidentActiveComments,
  UpdateCommentStatusByID,
  AddIncidentComment,
  UpdateCommentByID,
  UpdateIncident,
  DeleteIncident,
  GetTriggerByID,
  GetLoggedInSession,
  UpdateUserData,
  UpdatePassword,
  CookieConfig,
  GenerateSessionToken,
  VerifyToken,
  SendInvitationEmail,
  SendVerificationEmail,
  ResendInvitationEmail,
  GetAllUsersPaginatedDashboard,
  GetUserByIDDashboard,
  GetAllUsers,
  GetAllUsersPaginated,
  GetUsersCount,
  GetUserByID,
  GetUserByEmail,
  ManualUpdateUserData,
  DeleteMonitorCompletelyUsingTag,
  CloneMonitor,
  GetSiteDataByKey,
  MaskSiteDataSecret,
  MaskMonitorRecordSecrets,
  MaskTriggerSecrets,
  AlertConfigForCaller,
  RequireTriggerLinkPermission,
  GetMonitoringDataPaginated,
} from "$lib/server/controllers/controller.js";

import { ListDockerContainers } from "$lib/server/controllers/dockerController.js";
import { RestoreMonitorSecrets, ValidateTypeData } from "$lib/server/controllers/monitorsController.js";
import { StoredSecretError } from "$lib/server/storedSecrets.js";
import { SqlDbTypeError } from "$lib/server/db/repositories/monitors.js";
import { GetNowTimestampUTC } from "$lib/server/tool.js";
import {
  CreatePage,
  GetAllPages,
  GetPageById,
  UpdatePage,
  DeletePage,
  AddMonitorToPage,
  RemoveMonitorFromPage,
  GetPageMonitors,
  ReorderPageMonitors,
} from "$lib/server/controllers/pagesController.js";
import {
  CreateMaintenance,
  GetMaintenanceWithEvents,
  GetMaintenancesDashboard,
  UpdateMaintenance,
  DeleteMaintenance,
  CreateMaintenanceEvent,
  GetMaintenanceEventById,
  GetMaintenanceEventsByMaintenanceId,
  UpdateMaintenanceEvent,
  UpdateMaintenanceEventStatus,
  DeleteMaintenanceEvent,
  GetMaintenanceUpdates,
  AddMaintenanceUpdate,
  UpdateMaintenanceUpdate,
  DeleteMaintenanceUpdate,
  AddMonitorToMaintenance,
  RemoveMonitorFromMaintenance,
  GetMaintenanceMonitors,
  UpdateMaintenanceMonitorImpact,
} from "$lib/server/controllers/maintenanceController.js";
import {
  CreateMonitorAlertConfig,
  UpdateMonitorAlertConfig,
  GetMonitorAlertConfigById,
  GetMonitorAlertConfigsByMonitorTag,
  DeleteMonitorAlertConfig,
  ToggleMonitorAlertConfigStatus,
  GetMonitorAlertsV2Paginated,
  GetMonitorAlertConfigsPaginated,
  DeleteMonitorAlertV2,
  UpdateMonitorAlertV2Status,
  type MonitorAlertConfigRecord,
  type MonitorAlertV2Record,
} from "$lib/server/controllers/monitorAlertConfigController.js";

import {
  GetSubscribersByMethod,
  GetSubscriberWithSubscriptionsV2,
  GetSubscriberCountsByMethod,
  DeleteUserSubscription,
  UpdateUserSubscriptionStatus,
  GetAdminSubscribersPaginated,
  AdminUpdateSubscriptionStatus,
  AdminDeleteSubscriber,
  AdminAddSubscriber,
} from "$lib/server/controllers/userSubscriptionsController.js";
import {
  GetAllGeneralEmailTemplates,
  GetGeneralEmailTemplateById,
  UpdateGeneralEmailTemplate,
} from "$lib/server/controllers/generalTemplateController.js";
import {
  GetAllRoles,
  GetAllPermissions,
  GetRolePermissions,
  UpdateRolePermissions,
  GetRoleUsers,
  AddUserToRole,
  RemoveUserFromRole,
  CreateRole,
  UpdateRole,
  DeleteRole,
  GetUserPermissions,
  RequireAdvancedPermission,
  RequireEveryPermission,
  type Caller,
  RequirePermission,
  PermissionDeniedError,
} from "$lib/server/controllers/userController.js";
import type { SiteDataForNotification } from "$lib/server/notification/types";
import { alertToVariables, siteDataToVariables } from "$lib/server/notification/notification_utils";
import type { TriggerMeta } from "$lib/server/types/db.js";
import sendWebhook from "$lib/server/notification/webhook_notification.js";
import sendEmail from "$lib/server/notification/email_notification.js";
import sendDiscord from "$lib/server/notification/discord_notification.js";
import sendSlack from "$lib/server/notification/slack_notification.js";
import serverResolver from "$lib/server/resolver.js";
import { ACTION_PERMISSION_MAP, IsSubscriptionTemplate } from "$lib/allPerms.js";
import { TestOidcConnection } from "$lib/server/controllers/oidcController.js";
import { uploadImage } from "$lib/server/controllers/imageController.js";

export async function POST({ request, cookies, url }) {
  const payload = await request.json();
  let action = payload.action;
  let data = payload.data || {};
  let resp: any = {};

  let userDB = await GetLoggedInSession(cookies);
  if (!userDB) {
    return json({ error: "User not logged in" }, { status: 401 });
  }

  // Fetch user permissions once for the entire request
  const userPermissions = await GetUserPermissions(userDB.id);
  const caller = { id: userDB.id, permissions: userPermissions };

  // Check permission for the action
  const requiredPermission = ACTION_PERMISSION_MAP[action];
  if (requiredPermission === undefined) {
    return json({ error: "Unknown action" }, { status: 400 });
  }
  if (requiredPermission !== null) {
    try {
      RequirePermission(userPermissions, requiredPermission);
    } catch {
      return json({ error: "You do not have permission to perform this action" }, { status: 403 });
    }
  }

  try {
    if (action == "updateUser") {
      data.userID = userDB.id;
      resp = await UpdateUserData(data);
    } else if (action == "getAllSiteData") {
      resp = Object.fromEntries(
        Object.entries(await GetAllSiteData()).map(([key, value]) => [key, MaskSiteDataSecret(key, value)]),
      );
    } else if (action == "manualUpdate") {
      await ManualUpdateUserData(caller, data.id, data);
      resp = await GetUserByIDDashboard(data.id);
    } else if (action == "updatePassword") {
      data.userID = userDB.id;
      const passwordHash = await UpdatePassword(data);
      // The change ends every session of this user, so this browser gets a new one. It keeps the version of the session
      // that made the request, so a "Log out everywhere" after the session check ends the new one too.
      const { name, ...options } = CookieConfig(url.protocol);
      const sessionVersion = (await VerifyToken(cookies.get(name)!))?.sessionVersion ?? 0;
      cookies.set(name, await GenerateSessionToken(userDB, passwordHash, sessionVersion), options);
      resp = { success: true };
    } else if (action == "createNewUser") {
      await SendInvitationEmail(caller, data.email, data.role_ids, data.name);
      resp = await GetUserByEmail(data.email);
    } else if (action == "resendInvitation") {
      await ResendInvitationEmail(caller, data.email);
      resp = { success: true };
    } else if (action == "sendVerificationEmail") {
      const toId = parseInt(String(data.toId));
      if (!toId) {
        throw new Error("User ID is required");
      }
      // Non-self verification requires users.write permission
      if (toId !== userDB.id) {
        if (!userPermissions.has("users.write")) {
          return json({ error: "You do not have permission to perform this action" }, { status: 403 });
        }
      }
      await SendVerificationEmail(toId, userDB.id);
      resp = { success: true };
    } else if (action == "getUsers") {
      const page = parseInt(String(data.page)) || 1;
      const limit = parseInt(String(data.limit)) || 10;
      const filter: { is_active?: number } = {};
      if (data.is_active !== undefined && data.is_active !== null) {
        filter.is_active = parseInt(String(data.is_active));
      }
      const hasFilter = Object.keys(filter).length > 0 ? filter : undefined;
      const users = await GetAllUsersPaginatedDashboard({ page, limit }, hasFilter);
      const totalResult = await GetUsersCount(hasFilter);
      const total = totalResult ? Number(totalResult.count) : 0;
      resp = { users, total };
    } else if (action === "storeSiteData") {
      resp = await storeSiteData(caller, action, data);
    } else if (action == "storeMonitorData") {
      resp = await CreateUpdateMonitor(data);
    } else if (action == "updateMonitoringData") {
      data.type = GC.MANUAL;
      resp = await UpdateMonitoringData(data);
    } else if (action == "getMonitors") {
      const keepHeartbeatSecret = userPermissions.has("monitors.write");
      resp = (await GetMonitors(data)).map((monitor) => MaskMonitorRecordSecrets(monitor, keepHeartbeatSecret));
    } else if (action == "deleteMonitor") {
      resp = await DeleteMonitorCompletelyUsingTag(data.tag);
    } else if (action == "deleteMonitorData") {
      let status: MonitoringStatus | undefined;
      if (data.status !== undefined && data.status !== null && data.status !== "ALL") {
        if (!isMonitoringStatus(data.status)) {
          return json({ error: "Invalid monitoring status" }, { status: 400 });
        }
        status = data.status;
      }
      await db.deleteMonitorDataByTag(data.tag || undefined, data.start, data.end, status);
      resp = { success: true };
    } else if (action == "cloneMonitor") {
      resp = await CloneMonitor({
        sourceTag: String(data.sourceTag || ""),
        newTag: String(data.newTag || ""),
        newName: String(data.newName || ""),
      });
    } else if (action == "createUpdateTrigger") {
      resp = await CreateUpdateTrigger(data);
    } else if (action == "getTriggers") {
      resp = (await GetAllTriggers(data)).map(MaskTriggerSecrets);
    } else if (action == "updateMonitorTriggers") {
      resp = await UpdateTriggerData(data);
    } else if (action == "deleteTrigger") {
      resp = await DeleteTrigger(data.trigger_id);
    } else if (action == "getAllAlertsPaginated") {
      const page = parseInt(String(data.page)) || 1;
      const limit = parseInt(String(data.limit)) || 20;
      const filter: { alert_status?: "TRIGGERED" | "RESOLVED"; config_id?: number } = {};
      if (data.status && data.status !== "ALL") filter.alert_status = data.status as "TRIGGERED" | "RESOLVED";
      if (data.config_id) filter.config_id = parseInt(String(data.config_id));
      resp = await GetMonitorAlertsV2Paginated(page, limit, Object.keys(filter).length > 0 ? filter : undefined);
    } else if (action == "getMonitoringDataPaginated") {
      const page = parseInt(String(data.page)) || 1;
      const limit = parseInt(String(data.limit)) || 50;
      const filter: { monitor_tag?: string; status?: MonitoringStatus; start_time?: number; end_time?: number } = {};
      if (data.monitor_tag && data.monitor_tag !== "ALL") {
        filter.monitor_tag = data.monitor_tag;
      }
      if (data.status !== undefined && data.status !== null && data.status !== "ALL") {
        if (!isMonitoringStatus(data.status)) {
          return json({ error: "Invalid monitoring status" }, { status: 400 });
        }
        filter.status = data.status;
      }
      if (data.start_time) {
        filter.start_time = parseInt(String(data.start_time));
      }
      if (data.end_time) {
        filter.end_time = parseInt(String(data.end_time));
      }
      resp = await GetMonitoringDataPaginated(page, limit, Object.keys(filter).length > 0 ? filter : undefined);
    } else if (action == "getAPIKeys") {
      resp = await GetAllAPIKeys();
    } else if (action == "createNewApiKey") {
      RequireEveryPermission(caller, action, data.name);
      resp = await CreateNewAPIKey(data);
    } else if (action == "updateApiKeyStatus") {
      if (data.status !== "INACTIVE") RequireEveryPermission(caller, action, data.id);
      resp = await UpdateApiKeyStatus(data);
    } else if (action == "deleteApiKey") {
      const deleted = await DeleteApiKey(data);
      if (!deleted) {
        throw new Error("API key not found");
      }
      resp = { success: true };
    } else if (action == "getIncidents") {
      resp = await GetIncidentsDashboard(data);
    } else if (action == "getIncident") {
      resp = await GetIncidentByIDDashboard(data);
      if (!!!resp) {
        throw new Error("Incident not found");
      }
    } else if (action == "createIncident") {
      resp = await CreateIncident(data);
    } else if (action == "updateIncident") {
      resp = await UpdateIncident(data.id, data);
    } else if (action == "deleteIncident") {
      resp = await DeleteIncident(data.incident_id);
    } else if (action == "addMonitor") {
      resp = await AddIncidentMonitor(data.incident_id, data.monitor_tag, data.monitor_impact);
    } else if (action == "removeMonitor") {
      resp = await RemoveIncidentMonitor(data.incident_id, data.monitor_tag);
    } else if (action == "getComments") {
      resp = await GetIncidentActiveComments(data.incident_id);
    } else if (action == "addComment") {
      resp = await AddIncidentComment(data.incident_id, data.comment, data.state, data.commented_at);
    } else if (action == "deleteComment") {
      resp = await UpdateCommentStatusByID(data.incident_id, data.comment_id, "INACTIVE");
    } else if (action == "updateComment") {
      resp = await UpdateCommentByID(data.incident_id, data.comment_id, data.comment, data.state, data.commented_at);
    } else if (action == "testTrigger") {
      const trigger = await GetTriggerByID(data.trigger_id);
      const siteData = await GetAllSiteData();
      if (!trigger || !siteData) {
        throw new Error("Trigger not found");
      }
      //fetch the last monitor tag from monitoring data and use that for testing instead of "test-monitor"
      const lastMonitoringData = await GetMonitoringDataPaginated(1, 1);
      let testTag = "test-monitor";
      if (lastMonitoringData && lastMonitoringData.data && lastMonitoringData.data.length > 0) {
        testTag = lastMonitoringData.data[0].monitor_tag;
      }
      const triggerMetaParsed = JSON.parse(trigger.trigger_meta) as TriggerMeta;
      const testAlert: MonitorAlertConfigRecord = {
        id: 1,
        monitor_tag: testTag,
        alert_for: "STATUS",
        alert_value: "DOWN",
        failure_threshold: 1,
        success_threshold: 1,
        alert_description: "This is a test alert",
        create_incident: "NO",
        is_active: "YES",
        severity: "WARNING",
        created_at: new Date(),
        updated_at: new Date(),
      };
      const testAlertData: MonitorAlertV2Record = {
        id: 1,
        config_id: 1,
        monitor_tag: null,
        incident_id: 4,
        alert_status: Math.random() > 0.5 ? "TRIGGERED" : "RESOLVED",
        created_at: new Date(),
        updated_at: new Date(),
      };

      const templateSiteVars = siteDataToVariables(siteData);
      const templateAlertVars = alertToVariables(testAlert, testAlertData, templateSiteVars);
      if (trigger.trigger_type === "webhook") {
        resp = await sendWebhook(
          triggerMetaParsed.webhook_body,
          { ...templateAlertVars, ...templateSiteVars },
          triggerMetaParsed.url,
          JSON.stringify(triggerMetaParsed.headers),
          triggerMetaParsed.webhook_response_contains,
        );
      } else if (trigger.trigger_type === "email") {
        const toAddresses = triggerMetaParsed.to
          .trim()
          .split(",")
          .map((addr) => addr.trim())
          .filter((addr) => addr.length > 0);
        resp = await sendEmail(
          triggerMetaParsed.email_body,
          triggerMetaParsed.email_subject,
          { ...templateAlertVars, ...templateSiteVars },
          toAddresses,
          triggerMetaParsed.from,
        );
      } else if (trigger.trigger_type === "discord") {
        resp = await sendDiscord(
          triggerMetaParsed.discord_body,
          { ...templateAlertVars, ...templateSiteVars },
          triggerMetaParsed.url,
        );
      } else if (trigger.trigger_type === "slack") {
        resp = await sendSlack(
          triggerMetaParsed.slack_body,
          { ...templateAlertVars, ...templateSiteVars },
          triggerMetaParsed.url,
        );
      } else {
        throw new Error("Unsupported trigger type for testing");
      }
    } else if (action == "testMonitor") {
      let monitorReducedType: MonitorWithType;
      let settingsJson: Parameters<typeof ResolveMonitorValueDisplay>[0];
      if (data.monitor_id) {
        let monitors = await GetMonitorsParsed({ id: data.monitor_id });
        let monitor = monitors[0];
        if (!monitor) {
          throw new Error("Monitor not found");
        }
        if (monitor.monitor_type === "NONE") {
          throw new Error("Tests can't be run on monitor type NONE");
        }
        monitorReducedType = {
          tag: monitor.tag,
          monitor_type: monitor.monitor_type,
          type_data: monitor.type_data,
          cron: monitor.cron ? monitor.cron : undefined,
        };
        // The test runs the saved configuration, so its value display comes from there, not from the form
        settingsJson = monitor.monitor_settings_json;
      } else {
        if (!data.monitor_type || data.monitor_type === "NONE") {
          throw new Error("Tests can't be run on monitor type NONE");
        }
        if (data.monitor_type === "HEARTBEAT") {
          return json({ error: "Save the heartbeat monitor before testing it" }, { status: 400 });
        }
        if (data.type_data === null) {
          return json({ error: "type_data must be a JSON object" }, { status: 400 });
        }
        let parsedTypeData: unknown = data.type_data ?? {};
        if (typeof parsedTypeData === "string") {
          try {
            parsedTypeData = JSON.parse(parsedTypeData);
          } catch {
            return json({ error: "Invalid type_data JSON" }, { status: 400 });
          }
        }
        if (!parsedTypeData || typeof parsedTypeData !== "object" || Array.isArray(parsedTypeData)) {
          return json({ error: "type_data must be a JSON object" }, { status: 400 });
        }
        // The test runs what a save of this new monitor would store: no stored secret fills a mask, and a proxy that
        // a save refuses is refused here
        const typeData = RestoreMonitorSecrets(
          { monitor_type: data.monitor_type, type_data: parsedTypeData as Record<string, unknown> },
          undefined,
        );
        try {
          ValidateTypeData({ type_data: JSON.stringify(typeData) });
        } catch (err) {
          return json({ error: err instanceof Error ? err.message : "Invalid proxy URL" }, { status: 400 });
        }
        monitorReducedType = {
          // Not the client's tag, so a check cannot read the state of a saved monitor. The tag rule refuses this value.
          tag: "(unsaved)",
          monitor_type: data.monitor_type,
          type_data: typeData,
          cron: data.cron ? data.cron : undefined,
        };
        settingsJson = data.monitor_settings_json;
      }
      const serviceClient = new Service(monitorReducedType);
      const display = ResolveMonitorValueDisplay(settingsJson);
      // A type with no check returns null, which must stay null
      const result = await serviceClient.execute();
      resp = result && { ...result, display };
    } else if (action == "uploadImage") {
      resp = await uploadImage({ maxWidth: 256, maxHeight: 256, ...data });
    } else if (action == "deleteImage") {
      resp = await db.deleteImage(data.id);
    } else if (action == "getPages") {
      const pages = await GetAllPages();
      // Fetch monitors for each page
      const pagesWithMonitors = await Promise.all(
        pages.map(async (page) => {
          const monitors = await GetPageMonitors(page.id);
          return { ...page, monitors };
        }),
      );
      resp = pagesWithMonitors;
    } else if (action == "createPage") {
      resp = await CreatePage(data);
    } else if (action == "updatePage") {
      const { id, ...updateData } = data;
      resp = await UpdatePage(id, updateData);
    } else if (action == "deletePage") {
      await DeletePage(data.id);
      resp = { success: true };
    } else if (action == "addMonitorToPage") {
      await AddMonitorToPage(data.page_id, data.monitor_tag);
      resp = { success: true };
    } else if (action == "removeMonitorFromPage") {
      await RemoveMonitorFromPage(data.page_id, data.monitor_tag);
      resp = { success: true };
    } else if (action == "reorderPageMonitors") {
      await ReorderPageMonitors(data.page_id, data.monitor_tags);
      resp = { success: true };
    }
    // ============ Maintenance Actions ============
    else if (action == "getMaintenances") {
      resp = await GetMaintenancesDashboard(data);
    } else if (action == "getMaintenance") {
      resp = await GetMaintenanceWithEvents(data.id);
      if (!resp) {
        throw new Error("Maintenance not found");
      }
    } else if (action == "createMaintenance") {
      resp = await CreateMaintenance(data);
    } else if (action == "updateMaintenance") {
      const { id, ...updateData } = data;
      await UpdateMaintenance(id, updateData);
      resp = { success: true };
    } else if (action == "deleteMaintenance") {
      await DeleteMaintenance(data.id);
      resp = { success: true };
    } else if (action == "getMaintenanceEvents") {
      resp = await GetMaintenanceEventsByMaintenanceId(data.maintenance_id);
    } else if (action == "getMaintenanceEvent") {
      resp = await GetMaintenanceEventById(data.id);
      if (!resp) {
        throw new Error("Maintenance event not found");
      }
    } else if (action == "createMaintenanceEvent") {
      resp = await CreateMaintenanceEvent(data);
    } else if (action == "updateMaintenanceEvent") {
      const { id, ...updateData } = data;
      await UpdateMaintenanceEvent(id, updateData);
      resp = { success: true };
    } else if (action == "updateMaintenanceEventStatus") {
      resp = await UpdateMaintenanceEventStatus(data.id, data.status);
    } else if (action == "deleteMaintenanceEvent") {
      await DeleteMaintenanceEvent(data.id);
      resp = { success: true };
    } else if (action == "getMaintenanceUpdates") {
      resp = await GetMaintenanceUpdates(data.maintenance_id);
    } else if (action == "addMaintenanceUpdate") {
      resp = await AddMaintenanceUpdate(data.event_id, data.message);
    } else if (action == "updateMaintenanceUpdate") {
      await UpdateMaintenanceUpdate(data.event_id, data.id, data.message);
      resp = { success: true };
    } else if (action == "deleteMaintenanceUpdate") {
      await DeleteMaintenanceUpdate(data.event_id, data.id);
      resp = { success: true };
    } else if (action == "addMonitorToMaintenance") {
      await AddMonitorToMaintenance(data.maintenance_id, data.monitor_tag);
      resp = { success: true };
    } else if (action == "removeMonitorFromMaintenance") {
      await RemoveMonitorFromMaintenance(data.maintenance_id, data.monitor_tag);
      resp = { success: true };
    } else if (action == "getMaintenanceMonitors") {
      resp = await GetMaintenanceMonitors(data.maintenance_id);
    } else if (action == "updateMaintenanceMonitorImpact") {
      await UpdateMaintenanceMonitorImpact(data.maintenance_id, data.monitor_tag, data.monitor_impact);
      resp = { success: true };
    }
    // ============ Monitor Alert Config Actions ============
    else if (action == "createMonitorAlertConfig") {
      await RequireTriggerLinkPermission(userPermissions, data.trigger_ids);
      resp = AlertConfigForCaller(await CreateMonitorAlertConfig(data), userPermissions);
    } else if (action == "updateMonitorAlertConfig") {
      await RequireTriggerLinkPermission(userPermissions, data.trigger_ids, data.id);
      resp = AlertConfigForCaller(await UpdateMonitorAlertConfig(data), userPermissions);
    } else if (action == "getMonitorAlertConfig" || action == "getMonitorAlertConfigById") {
      const config = await GetMonitorAlertConfigById(data.id);
      if (!config) {
        throw new Error("Monitor alert config not found");
      }
      resp = AlertConfigForCaller(config, userPermissions);
    } else if (action == "getMonitorAlertConfigsByMonitorTag") {
      resp = (await GetMonitorAlertConfigsByMonitorTag(data.monitor_tag)).map((config) =>
        AlertConfigForCaller(config, userPermissions),
      );
    } else if (action == "deleteMonitorAlertConfig") {
      await DeleteMonitorAlertConfig(data.id);
      resp = { success: true };
    } else if (action == "toggleMonitorAlertConfigStatus") {
      resp = await ToggleMonitorAlertConfigStatus(data.id);
    } else if (action == "getAlertConfigsPaginated") {
      const page = parseInt(String(data.page)) || 1;
      const limit = parseInt(String(data.limit)) || 10;
      const filter: { monitor_tag?: string; is_active?: "YES" | "NO"; alert_for?: "STATUS" | "LATENCY" | "UPTIME" } =
        {};
      if (data.monitor_tag) filter.monitor_tag = data.monitor_tag;
      if (data.is_active) filter.is_active = data.is_active as "YES" | "NO";
      if (data.alert_for) filter.alert_for = data.alert_for as "STATUS" | "LATENCY" | "UPTIME";
      const result = await GetMonitorAlertConfigsPaginated(
        page,
        limit,
        Object.keys(filter).length > 0 ? filter : undefined,
      );
      resp = { ...result, configs: result.configs.map((config) => AlertConfigForCaller(config, userPermissions)) };
    } else if (action == "deleteMonitorAlertV2") {
      let alertId = data.id;
      if (data.deleteIncident === true) {
        if (!userPermissions.has("incidents.write")) {
          return json({ error: "You do not have permission to perform this action" }, { status: 403 });
        }
        // The incident is the one linked to this alert, never one from the request
        const alert = await db.getMonitorAlertV2ById(data.id);
        // MySQL also finds alert 41 for the id "41abc", so delete exactly the alert whose incident goes
        alertId = alert?.id ?? data.id;
        const incidentId = alert?.incident_id;
        // An incident that is already gone does not stop the delete of the alert
        if (incidentId && (await db.getIncidentById(incidentId))) {
          await DeleteIncident(incidentId);
        }
      }
      resp = await DeleteMonitorAlertV2(alertId);
    } else if (action == "updateMonitorAlertV2Status") {
      resp = await UpdateMonitorAlertV2Status(data.id, data.status);
    }

    // ============ User Subscriptions (Admin) ============
    else if (action == "getSubscribersByMethod") {
      const { method, page = 1, limit = 25 } = data;
      if (!method) {
        throw new Error("Method is required");
      }
      resp = await GetSubscribersByMethod(method, page, limit);
    } else if (action == "getSubscriberWithSubscriptions") {
      // V2: subscriberId is actually the method_id from subscriber_methods table
      const { subscriberId, method } = data;
      if (!subscriberId || !method) {
        throw new Error("subscriberId and method are required");
      }
      // Use V2 function which expects method_id
      const result = await GetSubscriberWithSubscriptionsV2(subscriberId);
      if (result) {
        // Map V2 result to expected format for compatibility with existing UI
        resp = {
          subscriber: {
            id: result.method.id,
            subscriber_send: result.method.method_value,
            subscriber_meta: result.user.email, // Store user email in meta for display
            subscriber_type: result.method.method_type,
            subscriber_status: result.method.status,
            created_at: result.method.created_at,
            updated_at: result.method.updated_at,
          },
          subscriptions: result.subscriptions.map((s) => ({
            id: s.id,
            subscriber_id: s.subscriber_method_id,
            subscription_method: result.method.method_type,
            event_type: s.event_type,
            status: s.status,
            created_at: s.created_at,
            updated_at: s.updated_at,
          })),
        };
      } else {
        resp = { subscriber: null, subscriptions: [] };
      }
    } else if (action == "getSubscriberCountsByMethod") {
      resp = await GetSubscriberCountsByMethod();
    } else if (action == "deleteUserSubscription") {
      const { subscriptionId } = data;
      if (!subscriptionId) {
        throw new Error("subscriptionId is required");
      }
      resp = await DeleteUserSubscription(subscriptionId);
    } else if (action == "updateUserSubscriptionStatus") {
      const { subscriptionId, status } = data;
      if (!subscriptionId || !status) {
        throw new Error("subscriptionId and status are required");
      }
      resp = await UpdateUserSubscriptionStatus(subscriptionId, status);
    }
    // ============ Email Template Config ============

    // ============ General Email Templates ============
    else if (action == "getGeneralEmailTemplates") {
      resp = await GetAllGeneralEmailTemplates();
    } else if (action == "getGeneralEmailTemplateById") {
      const { templateId } = data;
      if (!templateId) {
        throw new Error("Template ID is required");
      }
      resp = await GetGeneralEmailTemplateById(templateId);
      if (!resp) {
        throw new Error("Template not found");
      }
    } else if (action == "updateGeneralEmailTemplate") {
      const { templateId, template_subject, template_html_body, template_text_body } = data;
      if (!templateId) {
        throw new Error("Template ID is required");
      }
      if (typeof templateId !== "string") return json({ error: "Invalid template ID" }, { status: 400 });
      if (!IsSubscriptionTemplate(templateId)) RequireAdvancedPermission(caller, action, templateId);
      resp = await UpdateGeneralEmailTemplate(templateId, {
        template_subject,
        template_html_body,
        template_text_body,
      });
      if (!resp.success) {
        throw new Error(resp.error);
      }
    }
    // ============ Admin Subscribers Management ============
    else if (action == "getAdminSubscribers") {
      const page = parseInt(String(data.page)) || 1;
      const limit = parseInt(String(data.limit)) || 10;
      resp = await GetAdminSubscribersPaginated(page, limit);
    } else if (action == "adminUpdateSubscriptionStatus") {
      const { methodId, eventType, enabled } = data;
      if (!methodId || !eventType) {
        throw new Error("Method ID and event type are required");
      }
      resp = await AdminUpdateSubscriptionStatus(methodId, eventType, enabled);
      if (!resp.success) {
        throw new Error(resp.error);
      }
    } else if (action == "adminDeleteSubscriber") {
      const { methodId } = data;
      if (!methodId) {
        throw new Error("Method ID is required");
      }
      resp = await AdminDeleteSubscriber(methodId);
      if (!resp.success) {
        throw new Error(resp.error);
      }
    } else if (action == "adminAddSubscriber") {
      const { email, incidents, maintenances } = data;
      if (!email) {
        throw new Error("Email is required");
      }
      resp = await AdminAddSubscriber(email, incidents ?? false, maintenances ?? false);
      if (!resp.success) {
        throw new Error(resp.error);
      }
    } else if (action == "getSubscriptionsConfig") {
      let subscriptionsSettings = await GetSiteDataByKey("subscriptionsSettings");
      if (!!!subscriptionsSettings) {
        subscriptionsSettings = {
          enable: false,
          methods: {
            emails: {
              incidents: true,
              maintenances: true,
            },
          },
        };
      }
      resp = subscriptionsSettings;
    } else if (action == "getSiteDataByKey") {
      const { key } = data;
      if (!key) {
        throw new Error("Key is required");
      }
      let siteData = await GetSiteDataByKey(key);
      if (!!!siteData) {
        throw new Error("Site data not found for the given key");
      }
      resp = MaskSiteDataSecret(key, siteData);
    } else if (action == "updateSubscriptionsConfig") {
      requireSiteAccess(caller, action, "subscriptionsSettings");
      resp = await InsertKeyValue("subscriptionsSettings", JSON.stringify(data));
    } else if (action == "getRoles") {
      resp = await GetAllRoles();
    } else if (action == "getAllPermissions") {
      resp = await GetAllPermissions();
    } else if (action == "getRolePermissions") {
      resp = await GetRolePermissions(data.roleId);
    } else if (action == "updateRolePermissions") {
      resp = await UpdateRolePermissions(caller, data.roleId, data.permissionIds);
    } else if (action == "getRoleUsers") {
      resp = await GetRoleUsers(data.roleId);
    } else if (action == "addUserToRole") {
      resp = await AddUserToRole(caller, data.roleId, data.userId);
    } else if (action == "removeUserFromRole") {
      resp = await RemoveUserFromRole(caller, data.roleId, data.userId);
    } else if (action == "createRole") {
      resp = await CreateRole({ role_id: data.role_id, name: data.name });
    } else if (action == "updateRole") {
      resp = await UpdateRole(caller, data.roleId, { name: data.name, status: data.status });
    } else if (action == "deleteRole") {
      resp = await DeleteRole(caller, data.roleId, data.options);
    } else if (action == "listDockerContainers") {
      resp = await ListDockerContainers(data.type_data, data.monitor_id);
    }
    // ============ OIDC Group-Role Mappings ============
    else if (action == "getOidcGroupRoleMappings") {
      resp = await db.getAllOidcGroupRoleMappings();
    } else if (action == "upsertOidcGroupRoleMapping") {
      RequireEveryPermission(caller, action, data.role_id);
      if (!data.oidc_group || typeof data.oidc_group !== "string" || !data.oidc_group.trim()) {
        throw new Error("OIDC group name is required");
      }
      if (!data.role_id || typeof data.role_id !== "string") {
        throw new Error("Role ID is required");
      }
      const role = await db.getRoleById(data.role_id);
      if (!role) {
        throw new Error(`Role "${data.role_id}" not found`);
      }
      await db.upsertOidcGroupRoleMapping({
        oidc_group: data.oidc_group.trim(),
        role_id: data.role_id,
      });
      resp = { success: true };
    } else if (action == "deleteOidcGroupRoleMapping") {
      RequireEveryPermission(caller, action, data.id);
      const mappingId = Number(data.id);
      if (!Number.isInteger(mappingId) || mappingId <= 0) {
        throw new Error("Mapping ID is required");
      }
      await db.deleteOidcGroupRoleMapping(mappingId);
      resp = { success: true };
    } else if (action == "testOidcConnection") {
      // The test sends the settings to the sign-in server, so it asks for what saving them asks for.
      requireSiteAccess(caller, action, "oidcSettings");
      resp = await TestOidcConnection(data.settings);
    } else if (action == "getOidcSettingsMasked") {
      resp = MaskSiteDataSecret("oidcSettings", await GetSiteDataByKey("oidcSettings"));
    }
  } catch (error: unknown) {
    if (error instanceof PermissionDeniedError) return json({ error: error.message }, { status: 403 });
    console.log(error);
    const message = error instanceof Error ? error.message : String(error);
    resp = { error: message };
    const isBadRequest = error instanceof StoredSecretError || error instanceof SqlDbTypeError;
    return json(resp, { status: isBadRequest ? 400 : 500 });
  }
  return json(resp, { status: 200 });
}

function requireSiteAccess(caller: Caller, action: string, key: string) {
  const setting = siteDataKeys.find((entry) => entry.key === key);
  if (!setting) throw new Error("Invalid key: " + key);
  if (setting.dashboardAccess === "allPermissions") RequireEveryPermission(caller, action, key);
  if (setting.dashboardAccess === "advanced") RequireAdvancedPermission(caller, action, key);
}

async function storeSiteData(caller: Caller, action: string, data: Record<string, string>) {
  // Check the whole batch before writing the first setting.
  for (const key of Object.keys(data)) requireSiteAccess(caller, action, key);
  for (const [key, value] of Object.entries(data)) {
    await InsertKeyValue(key, key === "socialPreviewImage" ? (value ?? "") : value);
  }
  return { success: true };
}
