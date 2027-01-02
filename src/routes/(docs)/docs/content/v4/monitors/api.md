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
| `token_request`       | `object` or `null`                             | —                | Gets an [access token](#token-request) before the check                                                                                                        |

> [!WARNING]
> Header, body, URL, proxy and token request values support `$SECRET` env substitution: `$SECRET` reads the environment variable `KENER_VAR_SECRET` (see [custom variables](/docs/v4/setup/environment-variables#custom-variables)). If the URL, the token URL or the proxy uses plain `http://`, the substituted secrets and the access token are sent in cleartext — use `https://` unless the endpoint is on a trusted network.

## Get an access token first {#token-request}

Use this for a page that needs an access token that expires. Kener sends a `POST` first, reads the token from the JSON answer, and uses it in the check. In the dashboard, turn on **Get an access token first**.

| Field        | Dashboard field       | Default        | Notes                                                            |
| :----------- | :-------------------- | :------------- | :--------------------------------------------------------------- |
| `url`        | Token URL             | —              | Required                                                         |
| `headers`    | Token Request Headers | `[]`           | `{ key, value }[]`                                               |
| `body`       | Token Request Body    | `""`           | The dashboard starts with an OAuth client credentials body       |
| `token_path` | Token Field           | `access_token` | Where the token is in the JSON answer, with dots for nested keys |

**The token request**

- The content type is `application/x-www-form-urlencoded`. To send another one, add a `Content-Type` header.
- `$NAME` works in `url`, `headers` and `body`. In a form body, Kener percent-encodes the value of each `$NAME`, so a secret with `&`, `+` or `%` works. The text you type stays as it is. In any other body, the value goes in unchanged.
- It uses the monitor's `timeout`, `proxy` and `allowSelfSignedCert`. Each request gets the full timeout, and the token request must finish within it.
- It does not follow redirects, because a redirect could send your client secret to another server.

**Where the token goes**

- Write `{{token}}` in the monitor's `url`, a header or the `body`, and Kener puts the token there. The token is percent-encoded in the `url`, and in a text `body` when a header sets `Content-Type: application/x-www-form-urlencoded`.
- With no `{{token}}`, Kener sends `Authorization: Bearer <token>`. This replaces an `Authorization` header of the monitor.
- When the request has an `Authorization` header, Kener leaves the `user:password@` of the `url` out, because it would replace that header.

**How long Kener keeps a token**

- Kener uses a token again until 60 seconds before its `expires_in` (seconds) ends. With no `expires_in`, or with 60 or less, each check gets a new token.
- Tokens stay in memory only. Monitors share a token when their token request, `proxy` and `allowSelfSignedCert` are the same.
- If the page answers `401` to a kept token, Kener gets a new token and sends the check one more time.

If the token request fails, the monitor is **DOWN** with no response time, and Kener does not send the check or run the eval. The error starts with `Token request failed:`.

> [!IMPORTANT]
> The token URL is a [destination](/docs/v4/monitors/overview#stored-secrets). When you add or remove a token request on a saved monitor, or change its token URL, type the URL, header values, body and proxy URL again.

### OAuth client credentials {#token-oauth}

Set `KENER_VAR_OAUTH_CLIENT_ID` and `KENER_VAR_OAUTH_CLIENT_SECRET`.

```json
{
    "monitor_type": "API",
    "type_data": {
        "url": "https://api.example.com/health",
        "method": "GET",
        "token_request": {
            "url": "https://auth.example.com/oauth/token",
            "body": "grant_type=client_credentials&client_id=$OAUTH_CLIENT_ID&client_secret=$OAUTH_CLIENT_SECRET"
        }
    }
}
```

Some providers need one more value at the end of the body. Write it percent-encoded.

- **Auth0**: `&audience=https%3A%2F%2Fapi.example.com`
- **Microsoft Entra ID**: `&scope=<resource>%2F.default`
- **Okta**: `&scope=<scope>`

If the server accepts the client ID and secret only in a header, add the token request header `Authorization: Basic $OAUTH_BASIC` and set the body to `grant_type=client_credentials`. `KENER_VAR_OAUTH_BASIC` holds the output of this command:

```bash
printf '%s' 'CLIENT_ID:CLIENT_SECRET' | base64 | tr -d '\n'
```

### JSON login {#token-json-login}

```json
{
    "url": "https://api.example.com/login",
    "headers": [{ "key": "Content-Type", "value": "application/json" }],
    "body": "{\"username\":\"kener\",\"password\":\"$LOGIN_PASSWORD\"}",
    "token_path": "data.token"
}
```

This is the `token_request` object. Kener does not escape the value for JSON, so `KENER_VAR_LOGIN_PASSWORD` cannot contain `"` or `\`.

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

Custom eval code runs in a [sandbox](/docs/v4/monitors/overview#eval-sandbox).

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
- **`Token request failed: HTTP 401 invalid_client`**: check the client ID and secret, or [send them in a header](#token-oauth)
- **`Token request failed: HTTP 307`** or **`308`**: use the final token URL
- **`Token request failed: the response has no text value at access_token`**: set **Token Field** to where the token is in the answer
