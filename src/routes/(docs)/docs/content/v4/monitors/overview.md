---
title: Monitors Overview
description: Choose the right monitor type and understand how monitor status is computed
---

Monitors are checks that run on your schedule and write a status + latency sample. Use this page to pick the right monitor type and understand status behavior.

## Status values {#status}

Kener monitor results can be:

- **UP**: Check succeeded
- **DEGRADED**: Check succeeded but is unhealthy by your logic/threshold
- **DOWN**: Check failed
- **MAINTENANCE**: Overridden by an active maintenance window
- **NO_DATA**: No signal yet (mainly used by heartbeat monitors before first ping)

## Status priority {#status-priority}

Final status is resolved by priority:

```
MAINTENANCE > INCIDENT > REALTIME > DEFAULT
```

So realtime checks do not override an active maintenance or incident state.

## Scheduling {#scheduling}

Monitors run from cron expressions (for example `* * * * *` for every minute). Use tighter schedules for critical services and relaxed schedules for low-risk dependencies.

## Uptime calculation {#uptime-calculation}

Default uptime formula:

```
      UP + MAINTENANCE
-------------------------------- x 100
UP + MAINTENANCE + DEGRADED + DOWN
```

## Monitor types {#monitor-types}

- [API Monitor](/docs/v4/monitors/api) — HTTP/HTTPS checks with custom eval logic
- [Ping Monitor](/docs/v4/monitors/ping) — ICMP reachability/latency for hosts
- [TCP Monitor](/docs/v4/monitors/tcp) — TCP port open/timeout/error checks
- [DNS Monitor](/docs/v4/monitors/dns) — DNS record matching (`ANY`/`ALL`)
- [SSL Monitor](/docs/v4/monitors/ssl) — TLS certificate expiry thresholds
- [SQL Monitor](/docs/v4/monitors/sql) — Run SQL query against DB connection
- [Heartbeat Monitor](/docs/v4/monitors/heartbeat) — Push-based health signal
- [GameDig Monitor](/docs/v4/monitors/gamedig) — Game server query checks
- [gRPC Monitor](/docs/v4/monitors/grpc) — gRPC Health Checking Protocol
- [Docker Monitor](/docs/v4/monitors/docker) — Container state and healthcheck via the Docker Engine API, or the daemon itself
- [Group Monitor](/docs/v4/monitors/group) — Weighted aggregate of member monitors
- [Prometheus Monitor](/docs/v4/monitors/prometheus) — PromQL instant query with threshold-based status

## Value display {#value-display}

Each check records at most one value, and Kener shows it as a time (`ms`, `s`, `m`, or `h`). When the value has another meaning or unit, set **Value Display** on the monitor page, or `value_display` in `monitor_settings_json`. It works for every monitor type.

| Key        | Form field                                  | Notes                                                                                       |
| :--------- | :------------------------------------------ | :------------------------------------------------------------------------------------------ |
| `label`    | **Label**                                   | Up to 64 characters. Replaces "latency" in the texts of the monitor                         |
| `unit`     | **Unit**, under **The value is not a time** | Up to 16 characters, shown after the value and a space. `""` shows the number alone         |
| `decimals` | **Decimals**                                | Whole number from `0` to `6`. Without it, at most 2 decimals. Ignored when `unit` is absent |

The presence of `unit` sets the format:

- Without `unit`, the value is a time. A monitor with only a label shows, for example, "Response time" with `250ms`.
- With `unit`, the value is a plain number with that unit. Without a `label`, the texts say "Value".

Each key is optional, and Kener ignores an invalid one. The status page, embeds, latency badge, and manage tables use `value_display`. It changes only how the value is shown. Status, thresholds, alerts, and stored data do not change.

### Prometheus example {#value-display-prometheus}

A [Prometheus monitor](/docs/v4/monitors/prometheus) whose query returns a water temperature shows `17.3 °C` with:

```json
{
    "monitor_settings_json": {
        "value_display": { "unit": "°C", "decimals": 1, "label": "Water temperature" }
    }
}
```

### API eval example {#value-display-api}

An [API monitor](/docs/v4/monitors/api) can return any number as `latency`. This eval records the length of a queue:

```javascript
async function (statusCode, responseTime, responseRaw) {
    if (statusCode !== 200) {
        return { status: "DOWN", latency: 0 }
    }
    const { queue_length } = JSON.parse(responseRaw)
    return { status: queue_length > 100 ? "DEGRADED" : "UP", latency: queue_length }
}
```

The example returns `0` as `latency` for a failed request, so a monitor with the `unit` `items` then shows `0 items`. An API eval always stores a number: when it returns no number as `latency`, Kener stores the request time.

To show `42 items`, set:

```json
{
    "monitor_settings_json": {
        "value_display": { "unit": "items", "decimals": 0, "label": "Queue length" }
    }
}
```

### Limits {#value-display-limits}

- With `unit`, `0` and negative values are readings. Status pages, embeds, and badges show them.
- Without `unit`, the value is a time, and a value of `0` or less stays hidden.
- A check that gets no value stores nothing, for example a Prometheus query that fails or returns an empty result. The average, minimum, maximum, and charts leave it out. A time that a check did measure is stored even when the check failed, such as the duration of a timed-out SQL query.
- Rows that an earlier version of Kener wrote can hold `0` for a check without a value. Kener cannot tell them from a real `0`, so a monitor with a `unit` can show an old failed check as `0` until data retention deletes it.
- The `/api/v4` data responses return `0` where no value is stored. `PATCH /api/v4/monitors/{monitor_tag}/data/{timestamp}` without `latency` writes `0` into an empty value, so a monitor with a `unit` then shows `0`.
- A [group monitor](/docs/v4/monitors/group) uses its own `value_display`, not the one of its members.
- A `PATCH` merges `monitor_settings_json` one level deep. To remove the setting, send `"monitor_settings_json": { "value_display": null }`.

## Custom eval sandbox {#eval-sandbox}

API, Ping, TCP, and GameDig monitors run custom `eval` code in a sandbox. The sandbox is a separate JavaScript engine. It cannot reach the Kener server, its files, its environment variables, or the network.

Eval code can use:

- The JavaScript language, including `JSON`, `Math`, `Date`, regular expressions, and `async` functions
- `modules.cheerio` to parse HTML
- `atob` and `btoa`
- `console`, which writes nothing

Node.js and browser features do not exist in the sandbox. This includes `fetch`, `process`, `require`, `import()`, `Buffer`, `setTimeout`, `URL`, `TextDecoder`, `crypto`, and `Intl`. An eval that uses one reports **DOWN** with an error such as `'fetch' is not defined`.

`modules.cheerio` has `load`, `contains`, and `merge`. Write `modules.cheerio` as plain text in the eval, because Kener loads cheerio only when the eval contains the word `cheerio`. `Date` uses the time zone of the server. With no `Intl`, `toLocaleString()` adds no thousands separators or local date formats.

| Limit         | Value      |
| ------------- | ---------- |
| Run time      | 10 seconds |
| Memory        | 256 MB     |
| Evals at once | 2          |

When 2 evals already run, the next eval waits for a free slot. Its 10 seconds start when it begins to run.

An unchanged default eval is Kener's own code, so it runs outside the sandbox and never waits for a slot. After you change it, it is a custom eval.

An eval reports **DOWN** with type `ERROR` when it goes over a limit, throws an error, or returns a `status` that is not `UP`, `DEGRADED`, `DOWN`, or `MAINTENANCE`.

Cheerio runs about 20 times slower in the sandbox than in Node.js. A 1 MB page takes about 2 seconds. A response body above 100 MB can go over the memory limit.

### Replace `fetch` in an eval {#replace-fetch}

- **The second URL is fixed**: add a second [API monitor](/docs/v4/monitors/api). To show one status, add both monitors to a [Group monitor](/docs/v4/monitors/group). When only one of the two is **DOWN**, the group reports **DEGRADED**, so an alert on **DOWN** alone does not fire.
- **The check needs a login that returns an access token**: use the [token request](/docs/v4/monitors/api#token-request) of an API monitor.
- **The second URL comes from the first response, or the login gives no access token**: run your own script outside Kener. Make the script call the URL of a [Heartbeat monitor](/docs/v4/monitors/heartbeat) when every step passes.

## Stored secrets {#stored-secrets}

The dashboard and the REST API show these stored values as `********`: each header value, the request `body`, the header values and `body` of a [token request](/docs/v4/monitors/api#token-request), a SQL `connectionString`, a Docker `tlsKey`, and a heartbeat `secretString`. The `url` and `proxy` of an API or Prometheus monitor, and the token request `url`, show only their origin, for example `https://api.example.com/********`, because a URL can carry a token in its user info, path, or query. A Docker `daemon` address hides only its `user:password`. Monitor checks use the real values.

- The dashboard shows the heartbeat secret to users with `monitors.write`, so they can copy the heartbeat URL.
- A save that sends a masked value back keeps the stored value. To change a secret or a URL, type the full new value.
- Kener sends a stored secret only to the destination it was saved with. The destination is the `url` and `proxy` of an API or Prometheus monitor, the token request `url` of an API monitor, and the `daemon` and `connectionType` of a Docker monitor. A save that changes a destination or the monitor type must send every secret again. If it sends a masked value back, or a `PATCH` leaves a stored secret out, the save fails with `400` and names each field to send. A `PATCH` without `type_data` keeps every stored value, even when it changes `monitor_type`.
- A `PATCH` replaces `token_request` as a whole, so a stored header or body that it leaves out is removed.
- A `$SECRET` reference such as `Bearer $API_TOKEN` is masked too. The value stays in the environment variable `KENER_VAR_API_TOKEN`. Put a URL token in a reference too, for example `?token=$HEALTH_TOKEN`.

## Service URL {#service-url}

A monitor's **Service URL** (`external_url` in the API) is the public address of the service it checks. Visitors can see it, so do not put a password or token in it.

An absolute `http` or `https` URL shows as a link under the monitor's name and description on the status page, and as a button on the monitor page. Both keep the query string and remove a `user:password@` part. Other values get no link.

The `compact-list` and `compact-grid` layouts leave the link out of the status list. The member list of a group still shows it, except an inline list on `compact-grid`.

## Related docs {#related-docs}

- [Grace Period](/docs/v4/monitors/grace-period) — require N consecutive checks before a status change is recorded
- [Monitors (general)](/docs/v4/monitors)
- [Sharing Monitors](/docs/v4/sharing)
- [Alert Configurations](/docs/v4/alerting/alert-configurations)
