import { AllRecordTypes } from "$lib/clientTools";
import type english from "./en.json";

// These templates also resemble free-form text. Constrain the fields produced by
// dnsCall, pingCall and tcpCall before interpolating any translated message.
const transport = "DNS(?:-over-TLS)?";
const record = Object.keys(AllRecordTypes).join("|");
const host = "[^\\s;]+";
const lookup = [transport, record, host];
// The preview also runs while a numeric field is being edited, before Kener validates it.
const numericInput = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
// Saved values can retain whitespace accepted by Number(). The template already matches leading spaces.
const optionalNumericInput = "(?:" + numericInput + "\\s*)?";
export const statusAlertDescription =
  "Alert when {thresholdValue} consecutive checks result in {value}. Resolve after {resolveThreshold} successful check(s).";
export const diagnosticFields = new Map<keyof typeof english, readonly string[]>([
  [statusAlertDescription, [numericInput, "DOWN|DEGRADED|UP", numericInput]],
  [
    "Alert when latency exceeds {value}ms for {thresholdValue} consecutive checks. Resolve after {resolveThreshold} check(s) below threshold.",
    [optionalNumericInput, numericInput, numericInput],
  ],
  ["Use at least {value0} characters from A-Z a-z 0-9 . _ ~ -", ["\\d+"]],
  [
    "Send these values again: {value0}. A masked value is kept only while its destination stays as saved.",
    ["[^\\r\\n]+"],
  ],
  [
    "Alert when the uptime of the last {thresholdValue} check(s) is below {value}%. Resolve when the uptime of the last {thresholdValue} and of the last {resolveThreshold} check(s) is at least {value}%.",
    [numericInput, optionalNumericInput, numericInput, numericInput, optionalNumericInput],
  ],
  ["Host {value0} is unreachable.", [host]],
  ["Host {value0}:{value1} is {value2}", [host, "\\d+", "timeout|error|DOWN"]],
  ["No {value0} {value1} records returned for {value2}", lookup],
  ["No {value0} {value1} response found for {value2}", lookup],
  ["{value0} query failed for {value1} ({value2}): {value3}", [transport, host, record]],
  ["{value0} {value1} check did not return a definitive result for {value2}", lookup],
  ["{value0} {value1} mismatch for {value2}. Got: {value3}", lookup],
  ["{value0} {value1} mismatch for {value2}. Missing: {value3}", lookup],
]);

// Only these Kener diagnostics and alert descriptions arrive with their values already
// substituted. UI templates must pass values explicitly so they cannot match arbitrary logs.
export const expandedMessages: readonly (keyof typeof english)[] = [
  ...diagnosticFields.keys(),
  "A user with email {value0} already exists",
  "Cannot transition event from {value0} to {value1}",
  "Comment with id {value0} does not exist",
  'Container "{value0}" not found on {value1}',
  "Container healthcheck is unhealthy after {value0} failures{value1}",
  "Container is {value0} with exit code {value1}{value2}",
  "Error checking SSL for {value0}:",
  "Error executing SQL query for monitor with tag {value0}:",
  "Error in docker monitor {value0}:",
  "Error in gamedigEval for {value0}:",
  "Error in pingEval for {value0}",
  "Error in pingEval: {value0}",
  "Error in tcpEval for {value0}",
  "Error in tcpEval: {value0}",
  "Error while requesting game's information for {value0}:",
  "Eval error: {value0}",
  "Eval must return an object with a 'status' field (one of: {value0}), but 'status' was missing",
  "Eval returned invalid 'status' value \"{value0}\". Must be one of: {value1}",
  "Heartbeat secret breaks the rule. {value0}",
  "Hosts is undefined. The TCP monitor has changed in version 3.0.10. Please update your monitor with tag {tag}",
  "Hosts is undefined. The ping monitor has changed in version 3.0.10. Please update your monitor with tag {tag}",
  "Incident with id '{value0}' not found",
  "Incident with id {value0} does not exist",
  "Incident with id {value0} not found",
  "Invalid SSL port: {value0}",
  "Invalid alert_for value: {value0}. Must be one of: {value1}",
  "Invalid alert_status value: {value0}. Must be one of: {value1}",
  "Invalid alert_value for LATENCY alert: {value0}. Must be a positive number (milliseconds)",
  "Invalid alert_value for STATUS alert: {value0}. Must be one of: {value1}",
  "Invalid alert_value for UPTIME alert: {value0}. Must be a number between 0 and 100 (percentage)",
  "Invalid email: {value0}",
  "Invalid key: {value0}",
  "Invalid severity value: {value0}. Must be one of: {value1}",
  "Invalid status: {value0}. Allowed values are {value1} and {value2}",
  "Invalid value for key: {value0}",
  "Invalid value: {value0}. Must be one of: {value1}",
  "Invalid {value0}: {value1}. Must be a positive integer >= 1",
  "Issued by {value0}",
  "Maintenance event with id {value0} does not exist",
  "Maintenance with id {value0} does not exist",
  'Monitor "{value0}" already exists on this page',
  'Monitor "{value0}" not found on this page',
  "Monitor alert config with id '{value0}' not found",
  "Monitor alert with id '{value0}' not found",
  "Monitor with tag '{value0}' not found",
  "Monitor with tag {value0} does not exist",
  "Monitor {value0} is not attached to maintenance {value1}",
  "No container configured for monitor {value0}",
  "No heartbeat received in the last {value0} minutes",
  "OIDC Discovery failed: {value0}",
  "Page with id {value0} not found",
  'Page with path "{value0}" already exists',
  "Query execution exceeded timeout of {timeout}ms",
  "Request timed out after {value0}ms",
  'Role "{value0}" does not exist',
  'Role "{value0}" is not active',
  'Role "{value0}" not found',
  'Role ID "{value0}" is restricted and cannot be used',
  'Role with ID "{value0}" already exists',
  "SSL certificate for {value0} expired at {value1}.",
  "SSL certificate for {value0} expired at {value1}. Issued by {issuer}",
  "SSL certificate for {value0} expires at {value1} (in {value2} hours).",
  "SSL certificate for {value0} expires at {value1} (in {value2} hours). Issued by {issuer}",
  "SSL certificate for {value0} is not trusted: {value1}.",
  "SSL certificate for {value0} is not trusted: {value1}. Issued by {issuer}",
  "SSL check timed out after {value0}ms",
  "Service status: {value0}",
  'Target role "{value0}" not found',
  "Template with ID {value0} not found",
  "Timed out after {value0} ms",
  "Trigger with id '{value0}' not found",
  "Unsupported update type: {value0}",
  "timezone '{value0}' is not a known IANA time zone",
  "You cannot clone this role. Missing permissions: {value0}",
  "You do not have permission to perform this action. Missing permissions: {value0}",
];
