---
title: API Monitor
description: Monitor HTTP/HTTPS endpoints with custom methods, payloads, and eval logic
---

API monitors send HTTP requests and evaluate the response with JavaScript.

## Minimum setup {#minimum-setup}

1. Set `url`
2. Choose `method` (default `GET`)
3. Set `timeout` (default `10000` ms)
4. Save (optional: custom `eval` function)

## Configuration fields {#configuration-fields}

| Field                 | Type                                           | Default          | Notes                                                                                                                                                          |
| :-------------------- | :--------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`                 | `string`                                       | —                | Required                                                                                                                                                       |
| `method`              | `GET\|POST\|PUT\|PATCH\|DELETE\|HEAD\|OPTIONS` | `GET`            |                                                                                                                                                                |
| `headers`             | `{ key, value }[]`                             | `[]`             | Optional custom headers                                                                                                                                        |
| `body`                | `string`                                       | `""`             | Sent for non-GET/HEAD methods                                                                                                                                  |
| `timeout`             | `number`                                       | `10000`          | Request timeout in ms                                                                                                                                          |
| `allowSelfSignedCert` | `boolean`                                      | `false`          | Disables TLS verify when true                                                                                                                                  |
| `proxy`               | `string`                                       | —                | Optional forward proxy, e.g. `http://user:$PROXY_PASS@proxy.internal:3128`; overrides the [environment proxy](/docs/v4/setup/environment-variables#http-proxy) |
| `eval`                | `string` (JS function)                         | built-in default | Receives response details                                                                                                                                      |

> [!WARNING]
> Header, body, URL and proxy values support `$SECRET` env substitution: `$SECRET` reads the environment variable `KENER_VAR_SECRET` (see [custom variables](/docs/v4/setup/environment-variables#custom-variables)). If the URL (or an `http://` proxy) is unencrypted, the substituted secrets are sent in cleartext — use `https://` unless the endpoint is on a trusted network.

## Default eval behavior {#default-eval}

Built-in eval marks the monitor **UP** when:

- status code is `429`, or
- status code is in `2xx` or `3xx`

Otherwise it returns **DOWN**.

## Custom eval contract {#custom-eval-contract}

Your function receives:

- `statusCode`
- `responseTime`
- `responseRaw`
- `modules` (currently includes `cheerio`)

It must return:

```javascript
{ status: "UP" | "DEGRADED" | "DOWN" | "MAINTENANCE", latency: number }
```

Eval code runs in a [sandbox](/docs/v4/monitors/overview#eval-sandbox).

## Example {#example}

```json
{
    "monitor_type": "API",
    "type_data": {
        "url": "https://api.example.com/health",
        "method": "GET",
        "timeout": 10000
    }
}
```

## Troubleshooting {#troubleshooting}

- **Always DOWN**: verify URL/method/headers/body
- **TLS errors**: enable `allowSelfSignedCert` only for trusted self-signed endpoints
- **Eval errors**: simplify eval and validate return shape
- **`'fetch' is not defined`**: eval code has no Node.js or browser features; see the [sandbox](/docs/v4/monitors/overview#eval-sandbox)
- **`Failed to establish tunnel`**: the proxy refused the connection; see [proxy settings](/docs/v4/setup/environment-variables#http-proxy)
