---
title: "Alert Configurations"
description: "Create alert rules with thresholds, severity, and trigger routing"
---

Alert configurations define when notifications should be sent for a monitor.

## Required settings {#required-settings}

Each configuration needs:

- monitor
- alert type (`STATUS`, `LATENCY`, or `UPTIME`)
- alert value
- failure threshold
- success threshold
- at least one trigger

## Alert value by type {#alert-value-by-type}

| Alert type | Value format                      |
| :--------- | :-------------------------------- |
| `STATUS`   | `DOWN` or `DEGRADED`              |
| `LATENCY`  | latency threshold in milliseconds |
| `UPTIME`   | minimum uptime percentage         |

## Threshold behavior {#threshold-behavior}

- **Failure threshold**: consecutive failing evaluations before `TRIGGERED`
- **Success threshold**: consecutive passing evaluations before `RESOLVED`

The `LATENCY` threshold uses the same number that the check stores: milliseconds for a time, else the unit of the value, such as the degrees that a Prometheus query returns. This also applies to a monitor without a [value display](/docs/v4/monitors/overview#value-display), which never converts the value or the threshold. A check without a value counts as `0` here, also for a group where no member has a value.

For `UPTIME`, the thresholds are the number of latest checks that the uptime is calculated from: the alert is `TRIGGERED` when the uptime of the last **failure threshold** checks is below the value, and `RESOLVED` when the uptime of the last **failure threshold** checks and of the last **success threshold** checks are both at or above it.

Higher thresholds reduce noise; lower thresholds detect faster.

## Severity and incidents {#severity-and-incidents}

- Severity is `CRITICAL` or `WARNING`.
- Optional incident creation links alert events to incidents.

## Permissions {#permissions}

`alerts.read` shows alert configurations and alert logs. `alerts.write` changes them. These actions need one more permission:

- **Trigger details**: without `triggers.read`, the alert pages show only the name of each linked trigger. You cannot link another trigger, but you can keep or remove the linked ones.
- **Delete an alert log with its incident**: the **Also delete associated incident** option needs `incidents.write`. If other alert logs link to the same incident, they stay and lose the link.

## Common patterns {#common-patterns}

### Critical outage alert {#critical-outage-alert}

- Type: `STATUS`
- Value: `DOWN`
- Failure threshold: `1`
- Success threshold: `2`
- Severity: `CRITICAL`

### Performance alert {#performance-alert}

- Type: `LATENCY`
- Value: `1000`
- Failure threshold: `3`
- Success threshold: `5`
- Severity: `WARNING`

## Troubleshooting {#troubleshooting}

- **Not triggering**: verify configuration is active and conditions actually fail consecutively, or for `UPTIME` that the uptime is below the value (see [Threshold behavior](#threshold-behavior))
- **Not resolving**: verify success threshold and check for intermittent failures
- **No notifications**: verify attached trigger is active and correctly configured

## Related pages {#related-pages}

- [Triggers](/docs/v4/alerting/triggers)
- [Templates](/docs/v4/alerting/templates)
- [Webhook Examples](/docs/v4/alerting/webhook-examples)
