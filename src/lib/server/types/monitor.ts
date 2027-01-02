// Server-only monitor types (internal representation with all fields).

import type { PingHost, PingMonitorTypeData } from "$lib/types/ping.js";
import type { TcpHost, TcpMonitorTypeData } from "$lib/types/tcp.js";
import type { DockerMonitorTypeData } from "$lib/types/docker.js";

export interface MonitoringResult {
  status: string;
  /** null when the check got no reading. */
  latency: number | null;
  type: string;
  error_message?: string;
  raw_status?: string;
  /** Absolute SSL certificate expiry (ISO), present for SSL monitor checks only. */
  expiry_at?: string;
  /** Certificate issuer Common Name (CN), SSL checks only. */
  issuer_cn?: string | null;
  /** Certificate issuer Organization (O), SSL checks only. */
  issuer_o?: string | null;
  /** False when the certificate failed chain or host name verification, SSL checks only. */
  cert_trusted?: boolean;
}

export interface MonitoringResultTS {
  [timestamp: number]: MonitoringResult;
}

export interface NoneMonitorTypeData {
  overrideWithLastKnownStatus: boolean;
}
export interface TokenRequest {
  url: string;
  headers?: Array<{ key: string; value: string }>;
  body?: string;
  /** Where the token is in the JSON answer, with dots for nested keys. Default "access_token". */
  token_path?: string;
}
export interface ApiMonitorTypeData {
  url: string;
  body?: string;
  headers?: Array<{ key: string; value: string }>;
  method: string;
  timeout?: number;
  eval?: string;
  allowSelfSignedCert?: boolean;
  follow_redirects?: boolean;
  max_redirects?: number;
  proxy?: string; // http(s):// proxy URL; `$SECRET` substitution applies; empty = process env proxy
  /** Sent first, so that the check can use the access token it returns. */
  token_request?: TokenRequest | null;
}

export interface DnsMonitorTypeData {
  nameServer: string;
  host: string;
  lookupRecord: string;
  matchType: "ALL" | "ANY";
  values: string[];
  transport?: "UDP" | "TLS";
  tlsPort?: number;
  tlsServername?: string;
  allowSelfSignedCert?: boolean;
}

export type { PingHost, PingMonitorTypeData };
export type { TcpHost, TcpMonitorTypeData };

export interface SslMonitorTypeData {
  host: string;
  port?: string;
  degradedRemainingHours: number;
  downRemainingHours: number;
  /** TLS handshake timeout in ms (default 10000). */
  timeout?: number;
  /** Override SNI; useful when `host` is an IP. */
  tlsServername?: string;
  /** When true, a certificate that fails verification does not make the check DOWN. */
  allowSelfSignedCert?: boolean;
}

export interface SqlMonitorTypeData {
  dbType: string;
  connectionString: string;
  query: string;
  timeout?: number;
}

export interface HeartbeatMonitorTypeData {
  downRemainingMinutes: number;
  degradedRemainingMinutes: number;
  secretString: string;
  disableDegraded?: boolean;
}

export interface GroupMonitorMember {
  tag: string;
  /** Weight for this monitor. All weights in a group must sum to 1. */
  weight: number;
}

export type GroupMemberDisplay = "INLINE" | "DRAWER";

export interface GroupMonitorTypeData extends Record<string, unknown> {
  monitors: GroupMonitorMember[];
  executionDelay: number;
  latencyCalculation: "AVG" | "MAX" | "MIN";
  memberDisplay?: GroupMemberDisplay;
}

export interface GamedigMonitorTypeData {
  gameId: string;
  host: string;
  port: number;
  timeout?: number;
  eval?: string;
  guessPort?: boolean;
  requestRules?: boolean;
}

export interface GrpcMonitorTypeData {
  host: string;
  port: number;
  service?: string;
  tls?: boolean;
  insecure?: boolean;
  timeout?: number;
}

export interface PrometheusThreshold {
  operator: ">" | ">=" | "<" | "<=" | "==" | "!=";
  value: number;
}

export interface PrometheusMonitorTypeData {
  url: string; // Prometheus base URL, e.g. https://prom.example.com or https://host/prom
  query: string; // PromQL instant query
  down?: PrometheusThreshold; // matches when `metricValue <operator> value` -> DOWN
  degraded?: PrometheusThreshold; // matches when `metricValue <operator> value` -> DEGRADED
  noDataStatus?: "UP" | "DEGRADED" | "DOWN"; // empty-result status, default "DOWN"
  // Status for "Prometheus did not answer": transport failure, timeout, non-2xx, or a
  // malformed/non-success payload. Default "DOWN". Distinct from noDataStatus, which covers a
  // successful query that matched nothing — a lost scrape and an empty result mean different
  // things, and a monitor charting a capacity metric usually wants the former to read DEGRADED
  // rather than announce a false outage.
  errorStatus?: "UP" | "DEGRADED" | "DOWN";
  headers?: { key: string; value: string }[]; // optional; secret substitution applies
  timeout?: number; // ms, default 10000
  allowSelfSignedCert?: boolean; // default false
  proxy?: string; // as ApiMonitorTypeData.proxy
}

export type MonitorTypeData =
  | ApiMonitorTypeData
  | DnsMonitorTypeData
  | PingMonitorTypeData
  | TcpMonitorTypeData
  | SslMonitorTypeData
  | SqlMonitorTypeData
  | HeartbeatMonitorTypeData
  | GroupMonitorTypeData
  | GamedigMonitorTypeData
  | GrpcMonitorTypeData
  | PrometheusMonitorTypeData
  | DockerMonitorTypeData;

export interface Monitor<T = MonitorTypeData> {
  tag: string;
  type_data: T;
  cron?: string;
}

export type NoneMonitor = Monitor<NoneMonitorTypeData>;
export type ApiMonitor = Monitor<ApiMonitorTypeData>;
export type DnsMonitor = Monitor<DnsMonitorTypeData>;
export type PingMonitor = Monitor<PingMonitorTypeData>;
export type TcpMonitor = Monitor<TcpMonitorTypeData>;
export type SslMonitor = Monitor<SslMonitorTypeData>;
export type SqlMonitor = Monitor<SqlMonitorTypeData>;
export type HeartbeatMonitor = Monitor<HeartbeatMonitorTypeData>;
export type GroupMonitor = Monitor<GroupMonitorTypeData>;
export type GamedigMonitor = Monitor<GamedigMonitorTypeData>;
export type GrpcMonitor = Monitor<GrpcMonitorTypeData>;
export type PrometheusMonitor = Monitor<PrometheusMonitorTypeData>;
export type DockerMonitor = Monitor<DockerMonitorTypeData>;

export interface EvalResponse {
  status?: string;
  latency?: number;
  type?: string;
}
