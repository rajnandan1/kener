---
title: Email Setup
description: Configure SMTP, Resend, or MailKite for sending emails in Kener
---

Kener supports three methods for sending emails: SMTP, Resend, and MailKite. You can configure one or more, though SMTP will take precedence if both SMTP and Resend are configured.

## Configuration Priority {#configuration-priority}

If both SMTP and Resend are configured, Kener will use **SMTP** as the primary email service. Resend will only be used if SMTP is not configured. MailKite is used only when neither SMTP nor Resend is configured.

## SMTP Configuration {#smtp-configuration}

To use SMTP for sending emails, configure the following environment variables:

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=your-username
SMTP_PASS=your-password
SMTP_FROM_EMAIL=noreply@example.com
SMTP_SECURE=0
```

Kener accepts both naming styles for compatibility:

- Password: `SMTP_PASS` or `SMTP_PASSWORD`
- Sender: `SMTP_FROM_EMAIL` or `SMTP_SENDER`

### SMTP Variables {#smtp-variables}

| Variable                           | Description                        | Required |
| ---------------------------------- | ---------------------------------- | -------- |
| `SMTP_HOST`                        | SMTP server hostname               | Yes      |
| `SMTP_PORT`                        | SMTP server port (25, 587, or 465) | Yes      |
| `SMTP_USER`                        | SMTP authentication username       | Yes      |
| `SMTP_PASS` or `SMTP_PASSWORD`     | SMTP authentication password       | Yes      |
| `SMTP_FROM_EMAIL` or `SMTP_SENDER` | Sender email address               | Yes      |
| `SMTP_SECURE`                      | SSL/TLS mode (0 or 1)              | Yes      |

### Understanding SMTP_SECURE {#smtp-secure}

The `SMTP_SECURE` variable determines whether to use implicit SSL or STARTTLS:

- **Port 465**: Use `SMTP_SECURE=1` (expects implicit SSL)
- **Port 587**: Use `SMTP_SECURE=0` (uses STARTTLS)
- **Port 25**: Use `SMTP_SECURE=0` (uses STARTTLS)

Generally, port 465 expects implicit SSL (`SMTP_SECURE=1`), while port 587 and port 25 usually use STARTTLS (`SMTP_SECURE=0`).

## Resend Configuration {#resend-configuration}

To use [Resend](https://resend.com) for sending emails, configure the following environment variables:

```env
RESEND_API_KEY=re_123456789
RESEND_SENDER_EMAIL=noreply@example.com
```

### Resend Variables {#resend-variables}

| Variable              | Description                   | Required |
| --------------------- | ----------------------------- | -------- |
| `RESEND_API_KEY`      | Your Resend API key           | Yes      |
| `RESEND_SENDER_EMAIL` | Verified sender email address | Yes      |

> **Note:** Your sender email domain must be verified in your Resend account before you can send emails.

## MailKite Configuration {#mailkite-configuration}

To use [MailKite](https://mailkite.dev) for sending emails, configure the following environment variables:

```env
MAILKITE_API_KEY=mk_123456789
MAILKITE_SENDER_EMAIL=noreply@example.com
```

### MailKite Variables {#mailkite-variables}

| Variable                | Description                   | Required |
| ----------------------- | ----------------------------- | -------- |
| `MAILKITE_API_KEY`      | Your MailKite API key         | Yes      |
| `MAILKITE_SENDER_EMAIL` | Verified sender email address | Yes      |

> **Note:** Your sender domain must be verified in your MailKite account before you can send emails.

## Verification {#verification}

Kener will automatically detect which email service is configured:

1. If SMTP variables are set, Kener will use SMTP
2. If only Resend variables are set, Kener will use Resend
3. If only MailKite variables are set, Kener will use MailKite
4. If both SMTP and Resend are configured, **SMTP takes priority**
5. If no provider is configured, email functionality will be disabled

## Common SMTP Providers {#common-smtp-providers}

### Gmail {#gmail}

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=0
# Use App Password instead of regular password
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM_EMAIL=your-email@gmail.com
```

### SendGrid {#sendgrid}

```env
SMTP_HOST=smtp.sendgrid.net
SMTP_PORT=587
SMTP_SECURE=0
SMTP_USER=apikey
SMTP_PASS=your-sendgrid-api-key
SMTP_FROM_EMAIL=noreply@yourdomain.com
```

### AWS SES {#aws-ses}

```env
SMTP_HOST=email-smtp.us-east-1.amazonaws.com
SMTP_PORT=587
SMTP_SECURE=0
SMTP_USER=your-smtp-username
SMTP_PASS=your-smtp-password
SMTP_FROM_EMAIL=noreply@yourdomain.com
```

### Resend SMTP (SMTP relay mode) {#resend-smtp-relay}

```env
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_USER=resend
SMTP_PASS=re_xxxxxxxxxxxxx
SMTP_FROM_EMAIL=accounts@example.com
SMTP_SECURE=0
```

**Important gotcha**:

- `SMTP_SECURE=1` means **implicit TLS** (TLS handshake starts immediately on connect).
- `SMTP_SECURE=0` means **STARTTLS/upgrade** (plain connection first, then TLS upgrade).

For Resend SMTP, using ports like `587` (and provider-documented STARTTLS ports such as `2587`/`2465`) generally works with `SMTP_SECURE=0`.
If you force `SMTP_SECURE=1` on these ports, connections can time out because the server expects STARTTLS negotiation, not immediate implicit TLS.

Use `SMTP_SECURE=1` only with an implicit TLS port (commonly `465`).

### Groundmail {#groundmail}

```env
SMTP_HOST=smtp.groundmail.dev
SMTP_PORT=587
SMTP_SECURE=0
SMTP_USER=groundmail
SMTP_PASS=gmsmtp_xxxxxxxxxxxxx
SMTP_FROM_EMAIL=noreply@yourdomain.com
```

- `SMTP_USER` is always `groundmail`. `SMTP_PASS` is an SMTP credential (starts with `gmsmtp_`) created in the Groundmail dashboard under **SMTP**.
- Before Kener can email other people, verify the domain in `SMTP_FROM_EMAIL` and add a payment method in Groundmail. Until you do, Groundmail only sends from `noreply@mail.groundmail.dev` to your own account email; other recipients are rejected.
- If your host blocks outbound port 587, use `SMTP_PORT=2525` (also STARTTLS, so keep `SMTP_SECURE=0`).

See [Groundmail SMTP docs](https://docs.groundmail.dev/smtp).

## Troubleshooting {#troubleshooting}

### Email not sending {#email-not-sending}

1. Verify all required environment variables are set
2. Check SMTP credentials are correct
3. Ensure sender email is authorized by your SMTP provider
4. Check server logs for detailed error messages

> [!TIP]
> User invitations and verification emails depend on email setup. See [User Management](/docs/v4/user-management).

### Wrong port/SSL configuration {#wrong-port-ssl}

If you're getting connection errors, verify:

- Port 465 should use `SMTP_SECURE=1`
- Port 587 should use `SMTP_SECURE=0`
- Port 25 should use `SMTP_SECURE=0`

### Resend not working {#resend-not-working}

1. Verify your API key is correct
2. Ensure sender domain is verified in Resend dashboard
3. Check API key has proper permissions
4. If using Resend SMTP relay on `587`, set `SMTP_SECURE=0`
