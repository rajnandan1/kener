import type { MonitoringResult } from "../types/monitor.js";
import { Queue, Worker, Job, type JobsOptions } from "bullmq";
import q from "./q.js";
import {
  CreateIncident,
  InsertMonitoringData,
  AddIncidentComment,
  AddIncidentMonitor,
  GetIncidentByIDDashboard,
  GetAllSiteData,
  CreateNewIncidentWithCommentAndMonitor,
  IncidentCreateAlertMarkdown,
  ClosureCommentAlertMarkdown,
  IsUptimeLessThanXPercent,
  IsUptimeAtLeastXPercent,
} from "../controllers/controller.js";
import type { MonitorSettings, MonitorAlertConfigRecord, MonitorAlertV2Record, TriggerMeta } from "../types/db.js";
import { GetMonitorsParsed } from "../controllers/controller.js";
import {
  AddIncidentToAlert,
  CreateMonitorAlertV2,
  GetMonitorAlertConfigs,
  GetTriggersByMonitorAlertConfigId,
  ResolveMonitorAlertV2,
} from "../controllers/monitorAlertConfigController.js";
import type { IncidentInput } from "../controllers/incidentController.js";
import db from "../db/db.js";
import { getUnixTime, differenceInSeconds } from "date-fns";
import { parseDbTimestamp } from "../tool.js";
import GC from "../../global-constants.js";
import { alertToVariables, siteDataToVariables } from "../notification/notification_utils.js";
import sendEmail from "../notification/email_notification.js";
import sendWebhook from "$lib/server/notification/webhook_notification.js";
import sendSlack from "$lib/server/notification/slack_notification.js";
import sendDiscord from "$lib/server/notification/discord_notification.js";

import type { SiteDataForNotification } from "../notification/types.js";
let alertingQueue: Queue | null = null;

let worker: Worker | null = null;
const queueName = "alertingQueue";
const jobNamePrefix = "alertingJob";

interface JobData {
  monitor_name: string;
  monitor_tag: string;
  monitor_settings: MonitorSettings;
  monitor_alerts_configured: MonitorAlertConfigRecord;
  monitor_type: string;
  monitor_image: string;
  monitor_id: number;
  monitor_description: string;
  numerator: string;
  denominator: string;
  ts: number;
  status: string;
}

async function createNewIncident(
  alert: MonitorAlertV2Record,
  config: MonitorAlertConfigRecord,
  monitorName: string,
  monitorTag: string,
): Promise<{ incident_id: number }> {
  let startDateTime = getUnixTime(parseDbTimestamp(alert.created_at));
  let incidentInput: IncidentInput = {
    title: monitorName + " " + config.alert_for + ": " + config.alert_value,
    start_date_time: startDateTime,
    incident_source: "ALERT",
  };

  // Subscriber notification comes from AddIncidentComment (via
  // CreateNewIncidentWithCommentAndMonitor) — do not push here too.
  let update = IncidentCreateAlertMarkdown(alert, config, monitorName, monitorTag, GC.TRIGGERED);
  let incidentCreated = await CreateNewIncidentWithCommentAndMonitor(
    incidentInput,
    update,
    monitorTag,
    config.alert_value,
    config.alert_for,
  );

  return incidentCreated;
}

async function closeIncident(
  alert: MonitorAlertV2Record,
  config: MonitorAlertConfigRecord,
  monitorName: string,
  monitorTag: string,
): Promise<void> {
  //check if incident is already resolved
  if (!alert.incident_id) {
    console.log("No incident associated with this alert");
    return;
  }
  let incident = await GetIncidentByIDDashboard({
    incident_id: alert.incident_id,
  });
  if (!incident || incident.status === GC.CLOSED || incident.state === GC.RESOLVED) {
    console.log("Incident is already resolved or not found");
    return;
  }

  let incident_id = alert.incident_id;
  const comment = ClosureCommentAlertMarkdown(alert, config, monitorName, monitorTag, GC.RESOLVED);
  const updatedAt = getUnixTime(parseDbTimestamp(alert.updated_at));
  // Subscriber notification comes from AddIncidentComment — do not push here too.
  await AddIncidentComment(incident_id, comment, GC.RESOLVED, updatedAt);
}

async function sendAlertNotifications(
  activeAlert: MonitorAlertV2Record,
  monitor_alerts_configured: MonitorAlertConfigRecord,
  templateSiteVars: SiteDataForNotification,
  monitorTag?: string,
): Promise<void> {
  const templateAlertVars = alertToVariables(monitor_alerts_configured, activeAlert, templateSiteVars, monitorTag);
  const triggers = await GetTriggersByMonitorAlertConfigId(monitor_alerts_configured.id);

  for (let i = 0; i < triggers.length; i++) {
    const { id, name } = triggers[i];

    // One failing trigger must not keep the others from being notified.
    try {
      // Use the trigger as it is now: an earlier send can take long.
      const trigger = await db.getTriggerByID(id);
      if (!trigger || trigger.trigger_status === "INACTIVE") continue;

      // Fetch trigger template
      const triggerMetaParsed = JSON.parse(trigger.trigger_meta) as TriggerMeta;
      // Handle only email for now
      if (trigger.trigger_type === "email") {
        const toAddresses = triggerMetaParsed.to
          .trim()
          .split(",")
          .map((addr) => addr.trim())
          .filter((addr) => addr.length > 0);
        if (toAddresses.length === 0) {
          continue;
        }
        await sendEmail(
          triggerMetaParsed.email_body,
          triggerMetaParsed.email_subject,
          { ...templateAlertVars, ...templateSiteVars },
          toAddresses,
          triggerMetaParsed.from,
        );
      } else if (trigger.trigger_type === "webhook") {
        await sendWebhook(
          triggerMetaParsed.webhook_body,
          { ...templateAlertVars, ...templateSiteVars },
          triggerMetaParsed.url,
          JSON.stringify(triggerMetaParsed.headers),
          triggerMetaParsed.webhook_response_contains,
        );
      } else if (trigger.trigger_type === "discord") {
        await sendDiscord(
          triggerMetaParsed.discord_body,
          { ...templateAlertVars, ...templateSiteVars },
          triggerMetaParsed.url,
        );
      } else if (trigger.trigger_type === "slack") {
        await sendSlack(
          triggerMetaParsed.slack_body,
          { ...templateAlertVars, ...templateSiteVars },
          triggerMetaParsed.url,
        );
      } else {
        throw new Error("Unsupported trigger type for testing");
      }
    } catch (error) {
      console.error(`Error sending alert notification with trigger ${name}:`, error);
    }
  }
}

const getQueue = () => {
  if (!alertingQueue) {
    alertingQueue = q.createQueue(queueName);
  }
  return alertingQueue;
};

const addWorker = () => {
  if (worker) return worker;

  worker = q.createWorker(getQueue(), async function evaluate(job: Job): Promise<void> {
    const { monitor_name, monitor_tag, numerator, denominator, status } = job.data as JobData;
    const siteData = await GetAllSiteData();
    const templateSiteVars = siteDataToVariables(siteData);
    try {
      // Use the config as it is now. Evaluations with an old and a new threshold would undo each other's change.
      const [monitor_alerts_configured] = await GetMonitorAlertConfigs({
        id: (job.data as JobData).monitor_alerts_configured.id,
        is_active: GC.YES,
      });
      if (!monitor_alerts_configured) return;

      const typeOfConfig = monitor_alerts_configured.alert_for;
      const alertValue = monitor_alerts_configured.alert_value;
      const failureThreshold = monitor_alerts_configured.failure_threshold;
      const successThreshold = monitor_alerts_configured.success_threshold;

      // Get the alert of this specific monitor + config combination. Read it before the checks: an evaluation changes
      // the alert only if no other one changed it since.
      const latestAlert = await db.getLatestMonitorAlertV2(monitor_alerts_configured.id, monitor_tag);
      let activeAlert = latestAlert?.alert_status === GC.TRIGGERED ? latestAlert : undefined;

      // Determine if monitor is affected based on alert type
      let isAffected = false;
      let isUp = false;
      if (typeOfConfig === GC.STATUS) {
        //alertValue can be DOWN or DEGRADED
        isAffected = await db.consecutivelyStatusFor(monitor_tag, alertValue, failureThreshold);
      } else if (typeOfConfig === GC.LATENCY) {
        isAffected = await db.consecutivelyLatencyGreaterThan(monitor_tag, parseFloat(alertValue), failureThreshold);
      } else if (typeOfConfig === GC.UPTIME) {
        isAffected = await IsUptimeLessThanXPercent(
          monitor_tag,
          failureThreshold,
          parseFloat(alertValue),
          numerator,
          denominator,
        );
      } else {
        return;
      }

      if (isAffected) {
        // Trigger alert if not already active for this monitor
        if (!activeAlert) {
          activeAlert = await CreateMonitorAlertV2(monitor_alerts_configured.id, monitor_tag, latestAlert?.id ?? 0);
          // Another evaluation created an alert, the dashboard reopened one, or the monitor is no longer in the config
          if (!activeAlert) return;
          if (monitor_alerts_configured.create_incident === GC.YES) {
            let newIncidentNumber = await createNewIncident(
              activeAlert,
              monitor_alerts_configured,
              monitor_name,
              monitor_tag,
            );
            //update alert with incident number
            if (newIncidentNumber && newIncidentNumber.incident_id > 0) {
              const { incident_id } = newIncidentNumber;
              if (!(await db.addIncidentToAlert(activeAlert.id, incident_id, GC.TRIGGERED))) {
                // The alert was resolved while its incident was created, so nothing closed the incident. Close it before
                // the alert points to it, so that the evaluation that resolved the alert cannot close it too.
                const resolvedAlert = await db.getMonitorAlertV2ById(activeAlert.id);
                if (resolvedAlert) {
                  await closeIncident(
                    { ...resolvedAlert, incident_id },
                    monitor_alerts_configured,
                    monitor_name,
                    monitor_tag,
                  );
                }
                await AddIncidentToAlert(activeAlert.id, incident_id);
              }
              activeAlert = { ...activeAlert, incident_id };
            }
          }
          // Send triggered alert notifications
          await sendAlertNotifications(activeAlert, monitor_alerts_configured, templateSiteVars, monitor_tag);
          // A parallel evaluation of newer data may have found no alert to resolve yet
          await evaluate(job);
        }
      } else {
        // Resolve any existing alert
        if (activeAlert) {
          if (typeOfConfig === GC.STATUS) {
            isUp = await db.consecutivelyStatusFor(monitor_tag, GC.UP, successThreshold);
          } else if (typeOfConfig === GC.LATENCY) {
            isUp = await db.consecutivelyLatencyLessThan(monitor_tag, parseFloat(alertValue), successThreshold);
          } else if (typeOfConfig === GC.UPTIME) {
            const isUptimeBack = (lastX: number) =>
              IsUptimeAtLeastXPercent(monitor_tag, lastX, parseFloat(alertValue), numerator, denominator);
            // The uptime of a window without counted checks is NaN: not below the value, but not back either.
            isUp = (await isUptimeBack(failureThreshold)) && (await isUptimeBack(successThreshold));
          } else {
            isUp = false;
          }

          if (!isUp) {
            // Not yet recovered
            return;
          }

          //resolve the alert
          activeAlert = await ResolveMonitorAlertV2(activeAlert.id);
          // Another evaluation resolved the alert, and that one notifies
          if (!activeAlert) return;

          // If alert has an incident, add closure comment
          if (activeAlert.incident_id) {
            await closeIncident(activeAlert, monitor_alerts_configured, monitor_name, monitor_tag);
          }

          // Send resolution notifications
          await sendAlertNotifications(activeAlert, monitor_alerts_configured, templateSiteVars, monitor_tag);
          // A parallel evaluation of newer data may have found the alert still active
          await evaluate(job);
        }
      }
    } catch (error) {
      console.error("Error processing alerting job:", error);
    }

    // return { monitor_tag, monitor_settings_json, ts, status };
  });

  worker.on("completed", (job: Job, returnvalue: any) => {
    // const { monitor_tag, ts, status } = job.data as JobData;
    // console.log(`🚨 Alerting: ${monitor_tag} @ ${new Date(ts * 1000).toISOString()}`);
  });

  return worker;
};

export const push = async (monitor_tag: string, ts: number, status: string, options?: JobsOptions) => {
  if (!options) {
    options = {};
  }
  options.removeOnComplete = {
    age: 300, // keep up to 5 minutes
    count: 100, // keep up to 100 jobs
  };
  options.removeOnFail = {
    age: 24 * 3600, // keep up to 24 hours
  };
  const queue = getQueue();
  addWorker();

  //fetch monitorTyped from monitor_tag
  const monitors = await GetMonitorsParsed({ tag: monitor_tag });
  if (monitors.length === 0) {
    return;
  }
  const monitor = monitors[0];
  const monitorSettings = monitor.monitor_settings_json as MonitorSettings;

  //check if alerting is enabled for this monitor
  //get all monitor alert configs
  const monitorAlertsConfigurations = await GetMonitorAlertConfigs({
    monitor_tag: monitor.tag,
    is_active: GC.YES,
  });

  if (monitorAlertsConfigurations.length === 0) {
    return;
  }

  for (const monitorAlertConfig of monitorAlertsConfigurations) {
    const deDupId = `${monitor_tag}-${ts}-${monitorAlertConfig.id}`;

    const jobOptions: JobsOptions = {
      ...options,
      deduplication: {
        id: deDupId,
      },
    };
    await queue.add(
      jobNamePrefix + "_" + monitor_tag,
      {
        monitor_name: monitor.name,
        monitor_tag,
        monitor_settings: monitorSettings,
        monitor_alerts_configured: monitorAlertConfig,
        monitor_type: monitor.monitor_type,
        monitor_image: monitor.image,
        monitor_id: monitor.id,
        monitor_description: monitor.description,
        numerator: monitor.monitor_settings_json?.uptime_formula_numerator || GC.defaultNumeratorStr,
        denominator: monitor.monitor_settings_json?.uptime_formula_denominator || GC.defaultDenominatorStr,
        ts,
        status,
      },
      jobOptions,
    );
  }
};

//graceful shutdown
export const shutdown = async () => {
  if (worker) {
    await worker.close();
    worker = null;
  }
};

export default {
  push,
  shutdown,
};
