---
title: Email Templates
description: Generate and customize built-in email templates with template variables and usage references
---

Use **Manage → Templates** to edit Kener’s built-in general email templates.

## Quick setup {#quick-setup}

1. Open **Manage → Templates**.
2. Select a template from the dropdown.
3. Edit **Subject** and **HTML Body**.
4. Click **Update Template**.

> [!IMPORTANT]
> All templates require `email_templates.write`. Invitations, verification emails, and password resets also require [`advanced.write`](/docs/v4/user-management#advanced-settings). Editors can update the two subscription templates and `maintenance_update`.

## Available templates {#available-templates}

Kener currently includes these templates:

| Template ID                 | Purpose                                        |
| --------------------------- | ---------------------------------------------- |
| `invite_user`               | Team member invitation email                   |
| `verify_email`              | Email verification link email                  |
| `forgot_password`           | Password reset link email                      |
| `subscription_account_code` | OTP code for subscription account verification |
| `subscription_update`       | Incident update email for subscribers          |
| `maintenance_update`        | Maintenance update email for subscribers       |

## How customization works {#how-customization-works}

Each template has:

- `template_subject`
- `template_html_body`
- `template_text_body` (used as plain-text body when provided)

Kener renders the subject, the HTML body, and the text body with Mustache variables. Only the HTML body escapes HTML characters in a variable. Sections such as `{{#is_maintenance_reminder}}...{{/is_maintenance_reminder}}` work in all three. In the HTML body, `{{{variable}}}` inserts the value without escaping.

> [!NOTE]
> If `template_text_body` is empty, Kener falls back to generating plain-text content from rendered HTML.

## Common variables {#common-variables}

All templates can use site-level variables:

| Variable        |
| --------------- |
| `{{site_name}}` |
| `{{site_url}}`  |
| `{{logo}}`      |
| `{{favicon}}`   |
| `{{tagline}}`   |

## Variables by template {#variables-by-template}

### invite_user {#invite-user-variables}

| Variable                                                                  | Description               |
| ------------------------------------------------------------------------- | ------------------------- |
| `{{site_name}}`, `{{site_url}}`, `{{logo}}`, `{{favicon}}`, `{{tagline}}` | Site branding/context     |
| `{{invitation_link}}`                                                     | Invitation acceptance URL |

### verify_email {#verify-email-variables}

| Variable                                                                  | Description            |
| ------------------------------------------------------------------------- | ---------------------- |
| `{{site_name}}`, `{{site_url}}`, `{{logo}}`, `{{favicon}}`, `{{tagline}}` | Site branding/context  |
| `{{verification_link}}`                                                   | Email verification URL |

### forgot_password {#forgot-password-variables}

| Variable                                                                  | Description           |
| ------------------------------------------------------------------------- | --------------------- |
| `{{site_name}}`, `{{site_url}}`, `{{logo}}`, `{{favicon}}`, `{{tagline}}` | Site branding/context |
| `{{reset_link}}`                                                          | Password reset URL    |

### subscription_account_code {#subscription-account-code-variables}

| Variable                                                                  | Description                 |
| ------------------------------------------------------------------------- | --------------------------- |
| `{{site_name}}`, `{{site_url}}`, `{{logo}}`, `{{favicon}}`, `{{tagline}}` | Site branding/context       |
| `{{email_code}}`                                                          | OTP code sent to subscriber |

### subscription_update {#subscription-update-variables}

| Variable                                                                                | Description                                                                                                             |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `{{site_name}}`, `{{site_url}}`, `{{logo}}`, `{{favicon}}`, `{{tagline}}`               | Site branding/context                                                                                                   |
| `{{title}}`                                                                             | Event title                                                                                                             |
| `{{update_subject}}`                                                                    | Event subject line (also used by default subject template)                                                              |
| `{{update_text}}`                                                                       | Main update content: Markdown in the text body, HTML in the HTML body, where it needs three braces: `{{{update_text}}}` |
| `{{cta_text}}`                                                                          | Call-to-action text                                                                                                     |
| `{{cta_url}}`                                                                           | Call-to-action URL                                                                                                      |
| `{{update_id}}`                                                                         | Event/update identifier                                                                                                 |
| `{{event_type}}`                                                                        | Event category                                                                                                          |
| `{{update_state}}`                                                                      | Incident updates: the comment's state, e.g. `INVESTIGATING`                                                             |
| `{{#is_investigating}}`, `{{#is_identified}}`, `{{#is_monitoring}}`, `{{#is_resolved}}` | Incident updates: true for the comment's state                                                                          |
| `{{incident_impact}}`                                                                   | Incident updates: the worst impact among the incident's monitors that are not hidden, `DOWN`, `DEGRADED` or empty       |
| `{{#is_down}}`, `{{#is_degraded}}`                                                      | Incident updates: true for that worst impact                                                                            |
| `{{#is_maintenance}}`                                                                   | True for maintenance mails                                                                                              |

Maintenance mails use [`maintenance_update`](#maintenance-update-variables). Kener falls back to `subscription_update` for them only when the `maintenance_update` row is missing.

The flags let a template change its look by what the mail is about, which Mustache cannot do by comparing strings. For example, a banner only on resolved incidents:

```html
{{#is_resolved}}
<p style="background:#16a34a;color:#fff;padding:8px">Resolved</p>
{{/is_resolved}}
```

### maintenance_update {#maintenance-update-variables}

Sent to subscribers for each maintenance event enabled in [Maintenance notification settings](/docs/v4/setup/site-configuration#maintenance-notification-settings), and for each new [update](/docs/v4/maintenances/events#event-updates) on an event of an active maintenance. When Kener creates this template, on a new install or on the upgrade that adds it, it copies the subject, HTML body and text body of `subscription_update` as you edited them, so maintenance mails look as they did before. Without a `subscription_update` row, it uses the default content, which renders the same mail as the default `subscription_update`, with the `{{{update_text}}}` body. Later changes to `subscription_update` do not reach `maintenance_update`.

It gets every `subscription_update` variable above (`{{#is_maintenance}}` is always true), plus:

| Variable                            | Description                                                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{{maintenance_title}}`             | Maintenance title                                                                                                                                                         |
| `{{maintenance_description}}`       | Maintenance description, empty when there is none. Markdown, like `update_text`: write `{{{maintenance_description}}}` in the HTML body                                   |
| `{{maintenance_monitors}}`          | Affected monitors with their impact, e.g. `API(DOWN), Website(DEGRADED)`                                                                                                  |
| `{{maintenance_start}}`             | Start time in the notification timezone and the site's default language, followed by the timezone name and, except for `UTC`, its UTC offset at that time, e.g. `(UTC+2)` |
| `{{maintenance_end}}`               | End time, same format                                                                                                                                                     |
| `{{maintenance_timezone}}`          | IANA timezone of the times, `UTC` by default                                                                                                                              |
| `{{maintenance_starts_in_minutes}}` | Reminder only: whole minutes left before the start. Test `{{#is_maintenance_reminder}}`, not this number: a section treats `0` as false                                   |
| `{{maintenance_update_text}}`       | Update only: the text of the update. Markdown, like `update_text`: write `{{{maintenance_update_text}}}` in the HTML body                                                 |
| `{{#is_maintenance_created}}`       | True when the maintenance event is created                                                                                                                                |
| `{{#is_maintenance_reminder}}`      | True for the reminder sent before the start                                                                                                                               |
| `{{#is_maintenance_started}}`       | True when the maintenance starts                                                                                                                                          |
| `{{#is_maintenance_completed}}`     | True when the maintenance ends                                                                                                                                            |
| `{{#is_maintenance_cancelled}}`     | True when the maintenance is cancelled                                                                                                                                    |
| `{{#is_maintenance_update}}`        | True for a new update on a maintenance event                                                                                                                              |

Only the flag of the current event is set. The timezone comes from the `timezone` field of [Maintenance notification settings](/docs/v4/setup/site-configuration#maintenance-timezone). In a status mail, `update_text` is an English text with the times in the same timezone. In an update mail, `update_text` is the text of the update, the same as `maintenance_update_text`.

Example in French for all six events. **Subject**:

```text
{{#is_maintenance_reminder}}Rappel : {{/is_maintenance_reminder}}{{#is_maintenance_cancelled}}Annulée : {{/is_maintenance_cancelled}}{{#is_maintenance_update}}Mise à jour : {{/is_maintenance_update}}Maintenance {{maintenance_title}}
```

The subject is stored in a column of at most 255 characters, too few for a section per event, so this subject marks only the reminder, cancellation and update, and the other mails read `Maintenance <title>`.

**HTML Body**:

```html
<!DOCTYPE html>
<html lang="fr">
    <body style="font-family: sans-serif; color: #1f2937">
        <h1>{{site_name}}</h1>
        {{#is_maintenance_created}}
        <p>Une maintenance est planifiée : <strong>{{maintenance_title}}</strong>.</p>
        {{/is_maintenance_created}} {{#is_maintenance_reminder}}
        <p>La maintenance <strong>{{maintenance_title}}</strong> commence dans {{maintenance_starts_in_minutes}} minutes.</p>
        {{/is_maintenance_reminder}} {{#is_maintenance_started}}
        <p>La maintenance <strong>{{maintenance_title}}</strong> a commencé.</p>
        {{/is_maintenance_started}} {{#is_maintenance_completed}}
        <p>La maintenance <strong>{{maintenance_title}}</strong> est terminée.</p>
        {{/is_maintenance_completed}} {{#is_maintenance_cancelled}}
        <p>La maintenance <strong>{{maintenance_title}}</strong> est annulée.</p>
        {{/is_maintenance_cancelled}} {{#is_maintenance_update}}
        <p>Nouvelles de la maintenance <strong>{{maintenance_title}}</strong> :</p>
        {{{maintenance_update_text}}} {{/is_maintenance_update}} {{{maintenance_description}}}
        <table>
            <tr>
                <td>Services concernés</td>
                <td>{{maintenance_monitors}}</td>
            </tr>
            <tr>
                <td>Début</td>
                <td>{{maintenance_start}}</td>
            </tr>
            <tr>
                <td>Fin</td>
                <td>{{maintenance_end}}</td>
            </tr>
        </table>
        <p><a href="{{cta_url}}">Voir la maintenance</a></p>
        <p>L'équipe {{site_name}}</p>
    </body>
</html>
```

**Text Body**:

```text
{{#is_maintenance_created}}
Une maintenance est planifiée : {{maintenance_title}}.
{{/is_maintenance_created}}
{{#is_maintenance_reminder}}
La maintenance {{maintenance_title}} commence dans {{maintenance_starts_in_minutes}} minutes.
{{/is_maintenance_reminder}}
{{#is_maintenance_started}}
La maintenance {{maintenance_title}} a commencé.
{{/is_maintenance_started}}
{{#is_maintenance_completed}}
La maintenance {{maintenance_title}} est terminée.
{{/is_maintenance_completed}}
{{#is_maintenance_cancelled}}
La maintenance {{maintenance_title}} est annulée.
{{/is_maintenance_cancelled}}
{{#is_maintenance_update}}
Nouvelles de la maintenance {{maintenance_title}} :
{{maintenance_update_text}}
{{/is_maintenance_update}}

{{maintenance_description}}

Services concernés : {{maintenance_monitors}}
Début : {{maintenance_start}}
Fin : {{maintenance_end}}
{{cta_url}}
```

Replace **Text Body** too: the default one sends the English `update_text`. When it is empty, Kener sends the text of the HTML body.

With the timezone `Europe/Paris` and the default language `fr`, `{{maintenance_start}}` reads like `15 janv. 2026, 13:00:00 Europe/Paris (UTC+1)`.

## Best practices {#best-practices}

- Keep subject lines short and user-facing.
- Prefer editing wording and branding, not template structure.
- Keep Mustache variables exactly as documented.
- Test critical flows after updates (invite, verify, reset, subscription update, maintenance update).

## Troubleshooting {#troubleshooting}

- **Variables render blank**: confirm variable name spelling and braces.
- **Emails fail after edits**: verify template still contains required flow links (`invitation_link`, `verification_link`, `reset_link`).
- **Defaults did not come back after restart**: seeds only insert missing templates; existing customized templates are not overwritten.

## Related pages {#related-pages}

- [Email Setup](/docs/v4/setup/email-setup)
- [User Management](/docs/v4/user-management)
- [User Subscriptions](/docs/v4/subscriptions)
- [Alerting Templates](/docs/v4/alerting/templates)
