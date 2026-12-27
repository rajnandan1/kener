import { Ping } from "../ping.js";
import GC from "../../global-constants.js";
import { DefaultPingEval } from "../../anywhere.js";
import { RunMonitorEval } from "./evalSandbox.js";
import type { PingMonitor, MonitoringResult } from "../types/monitor.js";
import { ResolveMonitorValueDisplay } from "../../clientTools.js";

class PingCall {
  monitor: PingMonitor;

  constructor(monitor: PingMonitor) {
    this.monitor = monitor;
  }

  async execute(): Promise<MonitoringResult> {
    let hosts = this.monitor.type_data.hosts;
    let pingEval = !!this.monitor.type_data.pingEval ? this.monitor.type_data.pingEval : DefaultPingEval;
    let tag = this.monitor.tag;
    if (hosts === undefined) {
      return {
        status: GC.DOWN,
        latency: null,
        type: GC.ERROR,
        error_message:
          "Hosts is undefined. The ping monitor has changed in version 3.0.10. Please update your monitor with tag " +
          tag,
      };
    }
    let arrayOfPings = [];
    let errorMessages: string[] = [];
    for (let i = 0; i < hosts.length; i++) {
      const host = hosts[i];
      const result = await Ping(host.type, host.host, host.timeout, host.count);
      if (!result.alive) {
        errorMessages.push(`Host ${host.host} is unreachable.`);
      }
      arrayOfPings.push(result);
    }

    try {
      const { status, latency } = await RunMonitorEval(pingEval, [arrayOfPings]);
      // The default eval averages to 0 when no host replies, and that is not a round-trip time.
      // With a unit, the eval measures something else, such as a count of replies, and 0 is its reading.
      const keepsZero =
        arrayOfPings.some((ping) => ping.alive) ||
        ResolveMonitorValueDisplay(this.monitor.monitor_settings_json)?.unit !== undefined;
      return {
        status,
        latency: keepsZero ? (latency ?? null) : latency || null,
        type: GC.REALTIME,
        error_message: errorMessages.length > 0 ? errorMessages.join("; ") : undefined,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(`Error in pingEval for ${tag}`, message);
      return {
        status: GC.DOWN,
        latency: null,
        type: GC.ERROR,
        error_message: `Error in pingEval: ${message}`,
      };
    }
  }
}

export default PingCall;
