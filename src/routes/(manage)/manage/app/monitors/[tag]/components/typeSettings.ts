// What the type forms accept. MonitorTypeCard uses it for its Save button, and GeneralSettingsCard for Create Monitor,
// because a new monitor has no Save button of its own and the type form is not mounted while General Settings is open.
import {
  ValidateIpAddress,
  IsValidHost,
  IsValidNameServer,
  IsValidDnsResolver,
  IsValidURL,
  IsValidPort,
} from "$lib/clientTools";
import {
  GAMEDIG_SOCKET_TIMEOUT,
  DOCKER_CONNECTION_TYPES,
  DOCKER_CHECK_TYPES,
  IsValidProxyURL,
  IsValidHeartbeatSecret,
  IsSqlDbType,
} from "$lib/anywhere";
import type { GroupMonitorTypeData } from "$lib/server/types/monitor.js";
import type { MonitorType } from "$lib/types/monitor.js";

export const GROUP_MIN_TIMEOUT_MS = 1000;
export const GROUP_LATENCY_CALCULATION_OPTIONS = ["AVG", "MAX", "MIN"] as const;
export type GroupLatencyCalculation = (typeof GROUP_LATENCY_CALCULATION_OPTIONS)[number];
const GROUP_MIN_MONITORS = 2;

export function isGroupLatencyCalculation(value: unknown): value is GroupLatencyCalculation {
  return typeof value === "string" && GROUP_LATENCY_CALCULATION_OPTIONS.includes(value as GroupLatencyCalculation);
}

export const monitorTypeLabels: Record<MonitorType, string> = {
  API: "HTTP/API",
  PING: "Ping",
  TCP: "TCP Port",
  DNS: "DNS",
  NONE: "Manual",
  GROUP: "Group",
  SSL: "SSL Certificate",
  SQL: "Database",
  HEARTBEAT: "Heartbeat",
  GAMEDIG: "Game Server",
  GRPC: "gRPC Health",
  PROMETHEUS: "Prometheus",
  DOCKER: "Docker Container",
};

/** Values that the saved monitor already has. They pass unchanged, because the server can send them masked. */
export interface StoredTypeValues {
  secretString?: string;
  proxy?: string;
  url?: string;
  tokenUrl?: string;
  connectionString?: string;
}

// The server replaces a $NAME reference at each check, so a form cannot see the URL that starts with one
const startsWithReference = (value: unknown) => /^\$\w/.test(String(value));

export function IsTypeSettingsValid(
  monitorType: string | null | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  typeData: any,
  stored: StoredTypeValues = {},
): boolean {
  if (!monitorType || monitorType === "NONE") return true;

  switch (monitorType) {
    case "API": {
      const data = typeData as any;
      if (!data.url) return false;
      if (data.url !== stored.url && !startsWithReference(data.url) && !IsValidURL(data.url)) return false;
      if (!data.timeout || data.timeout < 1) return false;
      if (data.proxy && data.proxy !== stored.proxy && !IsValidProxyURL(data.proxy)) return false;
      if (data.token_request) {
        const { url } = data.token_request;
        if (!url) return false;
        if (url !== stored.tokenUrl && !startsWithReference(url) && !IsValidURL(url)) return false;
      }
      return true;
    }

    case "PING": {
      const data = typeData as any;
      if (!data.hosts || !Array.isArray(data.hosts) || data.hosts.length === 0) return false;
      for (const host of data.hosts) {
        if (!host.host) return false;
        if (ValidateIpAddress(host.host) !== host.type) return false;
        if (!host.timeout || host.timeout < 1) return false;
        if (!host.count || host.count < 1) return false;
      }
      return true;
    }

    case "TCP": {
      const data = typeData as any;
      if (!data.hosts || !Array.isArray(data.hosts) || data.hosts.length === 0) return false;
      for (const host of data.hosts) {
        if (!host.host) return false;
        if (ValidateIpAddress(host.host) !== host.type) return false;
        if (!host.timeout || host.timeout < 1) return false;
        if (!IsValidPort(host.port)) return false;
      }
      return true;
    }

    case "DNS": {
      const data = typeData as any;
      // A record name can have underscores, as _dmarc.example.com does; a host name cannot
      // One final dot is the DNS root: example.com. is the same name
      const recordName = String(data.host ?? "")
        .replaceAll("_", "a")
        .replace(/\.$/, "");
      if (!IsValidHost(recordName)) return false;
      const nameServer = (data.nameServer || "").trim();
      const transport = data.transport || "UDP";
      if (transport === "TLS") {
        if (!nameServer || !IsValidDnsResolver(nameServer)) return false;
        // Older records omit tlsPort. Clearing the number input sets it to undefined.
        if ("tlsPort" in data && !IsValidPort(data.tlsPort)) return false;
        const tlsServername = (data.tlsServername || "").trim();
        if (tlsServername && !IsValidHost(tlsServername)) return false;
      } else if (nameServer && !IsValidNameServer(nameServer)) {
        return false;
      }
      if (!data.lookupRecord) return false;
      if (!data.values || !Array.isArray(data.values) || data.values.length === 0) return false;
      const hasNonEmptyValue = data.values.some((val: string) => val && val.trim() !== "");
      if (!hasNonEmptyValue) return false;
      return true;
    }

    case "GROUP": {
      const data = typeData as Partial<GroupMonitorTypeData>;
      if (!data.monitors || !Array.isArray(data.monitors) || data.monitors.length < GROUP_MIN_MONITORS) return false;
      if (typeof data.executionDelay !== "number" || data.executionDelay < GROUP_MIN_TIMEOUT_MS) return false;
      if (!isGroupLatencyCalculation((data as GroupMonitorTypeData).latencyCalculation)) return false;
      // Weights must sum to 1
      const totalWeight = data.monitors.reduce((sum, m) => sum + (m.weight ?? 0), 0);
      if (Math.abs(totalWeight - 1) >= 0.01) return false;
      return true;
    }

    case "SSL": {
      const data = typeData as any;
      if (!data.host || ValidateIpAddress(String(data.host).trim()) === "Invalid") return false;
      if (!IsValidPort(data.port)) return false;
      const degraded = Number(data.degradedRemainingHours ?? NaN);
      const down = Number(data.downRemainingHours ?? NaN);
      if (!Number.isFinite(degraded) || degraded < 0) return false;
      if (!Number.isFinite(down) || down < 0) return false;
      if (degraded <= down) return false;
      if (
        data.timeout !== undefined &&
        (typeof data.timeout !== "number" || !Number.isFinite(data.timeout) || data.timeout < 1)
      )
        return false;
      const sslServername = (data.tlsServername || "").trim();
      if (sslServername && !IsValidHost(sslServername)) return false;
      return true;
    }

    case "SQL": {
      const data = typeData as any;
      if (!IsSqlDbType(data.dbType)) return false;
      if (!data.connectionString) return false;
      if (
        data.connectionString !== stored.connectionString &&
        !startsWithReference(data.connectionString) &&
        !data.connectionString.startsWith("postgresql://") &&
        !data.connectionString.startsWith("postgres://") &&
        !data.connectionString.startsWith("mysql://")
      )
        return false;
      if (!data.timeout || data.timeout < 1) return false;
      if (!data.query) return false;
      return true;
    }

    case "HEARTBEAT": {
      const data = typeData as any;
      const down = Number(data.downRemainingMinutes);
      if (!Number.isFinite(down)) return false;
      if (data.disableDegraded === true) {
        if (down < 1) return false;
      } else {
        const degraded = Number(data.degradedRemainingMinutes);
        if (!(degraded >= 1) || !(down > degraded)) return false;
      }
      if (data.secretString !== stored.secretString && !IsValidHeartbeatSecret(data.secretString)) return false;
      return true;
    }

    case "GAMEDIG": {
      const data = typeData as any;
      if (!data.host || ValidateIpAddress(data.host) === "Invalid") return false;
      if (!IsValidPort(data.port)) return false;
      if (!data.gameId) return false;
      if (!data.timeout || data.timeout < GAMEDIG_SOCKET_TIMEOUT) return false;
      return true;
    }

    case "GRPC": {
      const data = typeData as any;
      if (!data.host) return false;
      if (!IsValidPort(data.port)) return false;
      if (!data.timeout || data.timeout < 1) return false;
      return true;
    }

    case "PROMETHEUS": {
      const data = typeData as any;
      if (!data.url) return false;
      if (data.url !== stored.url && !startsWithReference(data.url) && !IsValidURL(data.url)) return false;
      if (data.proxy && data.proxy !== stored.proxy && !IsValidProxyURL(data.proxy)) return false;
      if (!data.query || !data.query.trim()) return false;
      for (const key of ["down", "degraded"] as const) {
        const t = data[key];
        if (t !== undefined && t !== null) {
          const validOp = [">", ">=", "<", "<=", "==", "!="].includes(t.operator);
          if (!validOp || typeof t.value !== "number" || !Number.isFinite(t.value)) return false;
        }
      }
      if (
        data.timeout !== undefined &&
        (typeof data.timeout !== "number" || !Number.isFinite(data.timeout) || data.timeout < 1)
      )
        return false;
      return true;
    }

    case "DOCKER": {
      const data = typeData as any;
      const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
      if (!DOCKER_CONNECTION_TYPES.includes(data.connectionType)) return false;
      if (!DOCKER_CHECK_TYPES.includes(data.checkType)) return false;
      if (!text(data.daemon)) return false;
      for (const key of ["tlsCa", "tlsCert", "tlsKey"]) {
        if (data[key] != null && typeof data[key] !== "string") return false;
      }
      // Client certificate and key are a matched pair: both or neither.
      if (!!text(data.tlsCert) !== !!text(data.tlsKey)) return false;
      if (data.checkType === "container" && !text(data.containerName)) return false;
      if (typeof data.timeout !== "number" || !Number.isFinite(data.timeout) || data.timeout < 1) return false;
      return true;
    }

    default:
      return true;
  }
}
