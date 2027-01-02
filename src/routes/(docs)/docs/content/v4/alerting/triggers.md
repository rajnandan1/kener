---
title: "Alert Triggers"
description: "Configure Webhook, Discord, Slack, and Email delivery channels"
---

Triggers are delivery channels used by alert configurations.

A trigger that is switched off with the **Status** switch on its page receives no alert notifications, neither triggered nor resolved. **Test Trigger** still sends through it.

## Supported trigger types {#supported-trigger-types}

Runtime currently supports:

- `webhook`
- `discord`
- `slack`
- `email`

## Trigger meta by type {#trigger-meta-by-type}

| Type      | Key fields                                                    |
| :-------- | :------------------------------------------------------------ |
| `webhook` | `url`, `headers`, `webhook_body`, `webhook_response_contains` |
| `discord` | `url`, `discord_body`                                         |
| `slack`   | `url`, `slack_body`                                           |
| `email`   | `to`, `from`, `email_subject`, `email_body`                   |

> [!NOTE]
> For webhook headers, use an array shape: `[{"key":"Authorization","value":"Bearer $TOKEN"}]`.

## Response check {#response-check}

Some APIs answer HTTP 200 to a request that they refuse, and put the error in the response body. By default, Kener reports each 2xx answer to a webhook as sent.

To detect a refused request, set **Response must contain** on the webhook trigger to a text that only a successful response contains. If the text is missing, Kener reports an error in the log and on **Test Trigger**, with the start of the response.

- The match is exact and case-sensitive. Kener ignores spaces before and after the text.
- `$VAR_NAME` and Mustache variables do not work in this field.
- A response with an error status such as 500 is always an error.

## Template variables {#template-variables}

Trigger bodies/subjects can use Mustache variables. Use the canonical list in [Templates](/docs/v4/alerting/templates).

## Secret handling {#secret-handling}

Use `$VAR_NAME` for runtime environment substitution in URL, headers, and body. Kener reads it from the environment variable `KENER_VAR_VAR_NAME`, for example `$API_TOKEN` from `KENER_VAR_API_TOKEN`. See [custom variables](/docs/v4/setup/environment-variables#custom-variables).

Examples:

- URL: `https://hooks.example.com/$HOOK_ID`
- Header value: `Bearer $API_TOKEN`
- Body value: `"token": "$WEBHOOK_SECRET"`

The dashboard shows a stored trigger URL as its origin plus `/********`, for example `https://hooks.slack.com/********`, because Slack and Discord put the token in the URL path. Each header value shows as `********`. A save that sends the masked URL or header back keeps the stored value. To change it, type the new value. A save that changes the URL must also send each header value again, because Kener sends stored headers only to the URL they were saved with.

The dashboard shows the body as stored, to every user with `triggers.read`. Write a secret in the body as a `$VAR_NAME` reference, never as the raw value.

## Testing triggers {#testing-triggers}

Use the trigger test flow in Manage UI to validate payload, auth, and destination behavior before attaching to production alerts.

## Webhook provider examples {#webhook-provider-examples}

Telegram, PagerDuty, Teams, and other provider payload examples are in:

- [Alerting Trigger Examples Guide](/docs/v4/guides/alerting-trigger-examples)
