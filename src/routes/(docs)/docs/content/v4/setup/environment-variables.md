---
title: Environment Variables
description: Configuration guide for all environment variables used in Kener, including required, optional, and custom variables
---

Environment variables allow you to configure Kener without modifying code. They're essential for managing secrets, deployment settings, and runtime behavior.

## Required Variables {#required-variables}

### KENER_SECRET_KEY {#kener-secret-key}

**Purpose**: Secret key for signing JWT tokens and hashing API keys.

**Used For**:

- User session tokens
- Password reset, invitation, and email verification links
- API key validation

**Requirements**:

- Must be a strong, random string
- Minimum 32 characters recommended
- Keep secret and never commit to version control
- Change immediately if compromised

**Example**:

```bash
KENER_SECRET_KEY=your-super-secret-random-string-min-32-chars
```

**Generate a Strong Key**:

```bash
# Using OpenSSL
openssl rand -base64 32

# Using Node.js
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

> [!WARNING]
> Kener has no fallback key. When `KENER_SECRET_KEY` is unset or empty, the sign-in page shows **Set up not completed**, and sign-in, password reset, and API keys stay off. Kener also logs a startup warning when the key is unset or is an example value from these docs, such as `replace_me_with_a_random_string`.

> [!IMPORTANT]
> Changing `KENER_SECRET_KEY` signs everyone out and stops every existing API key. Create new API keys after the change.

### ORIGIN {#origin}

**Purpose**: The public-facing URL of your Kener instance. Set it, unless you serve one instance on [several domains](#several-domains).

On the first start, Kener also saves the origin of `ORIGIN` (scheme, host and port, without any path) as the Site URL, or `http://localhost:3000` when `ORIGIN` is unset. The Site URL is used in RSS links and in invitation, verification and password reset emails. Changing `ORIGIN` later does not change the saved Site URL, so update it in **Site Configurations**.

**Why It's Required**: Kener rejects a form submission (login, signup, etc.) whose `Origin` header names another host, unless [`CSRF_TRUSTED_ORIGINS`](#several-domains) lists that origin. Without `ORIGIN` or `HOST_HEADER`, Kener shows **Set up not completed** and the admin pages stay closed.

**Requirements**:

- Must include protocol (`http://` or `https://`)
- Must match the URL users access in their browser
- No trailing slash
- Not needed during local development (`vite dev` infers it automatically)

**Examples**:

```bash
# Local Docker testing
ORIGIN=http://localhost:3000

# Production
ORIGIN=https://status.example.com

# With custom port
ORIGIN=https://status.example.com:8443

# With base path
ORIGIN=https://example.com
```

> [!CAUTION]
> A wrong `ORIGIN` makes Kener reject form submissions with **"Cross-site POST form submissions are forbidden"**. Use the exact host that users open in their browser.

#### Several domains on one instance {#several-domains}

`ORIGIN` holds one URL. To serve one instance on several domains, for example a custom domain and the hosting platform's URL, leave `ORIGIN` unset and let Kener read the origin from each request:

| Variable               | Value                   | Purpose                                                   |
| :--------------------- | :---------------------- | :-------------------------------------------------------- |
| `ORIGIN`               | not set                 | Turns off the fixed origin                                |
| `PROTOCOL_HEADER`      | `x-forwarded-proto`     | Reads the scheme from the proxy header                    |
| `HOST_HEADER`          | `x-forwarded-host`      | Reads the host from the proxy header                      |
| `CSRF_TRUSTED_ORIGINS` | comma-separated origins | Lists more origins that may submit forms, such as sign-in |

```bash
PROTOCOL_HEADER=x-forwarded-proto
HOST_HEADER=x-forwarded-host
CSRF_TRUSTED_ORIGINS=https://status.example.com,https://kener.up.railway.app
```

- Leave `ORIGIN` out of your environment. Do not set it to an empty value, because the server then does not start.
- The supplied `docker-compose.yml` does not pass these variables from `.env` to Kener. In the `environment` section of the `kener` service, remove the `ORIGIN` line and add `PROTOCOL_HEADER`, `HOST_HEADER` and `CSRF_TRUSTED_ORIGINS`.
- Set `PROTOCOL_HEADER` and `HOST_HEADER` only behind a proxy that sets these headers on every request. A client can send them too.
- Each `CSRF_TRUSTED_ORIGINS` entry is a full origin, such as `https://status.example.com`. The scheme and port must match the address in the browser. Kener ignores an entry without `http://` or `https://`.
- Set `CSRF_TRUSTED_ORIGINS` when your proxy sends the same forwarded host for every domain. Cloudflare in front of Railway does this. Without it, sign-in from the other domains fails with **"Cross-site POST form submissions are forbidden"**, and the message names the origin.
- On a single domain, leave `CSRF_TRUSTED_ORIGINS` unset.
- Sign-in cookies are `Secure` when the proxy reports `https` in the `PROTOCOL_HEADER` header.
- [OIDC](/docs/v4/oidc) sign-in works only on the domain that the proxy forwards. If your proxy forwards each domain's own host, register the redirect URI of each domain at your identity provider (`https://<domain>/account/oidc/callback`, with your base path before `/account` if you set one). If your proxy sends one host for every domain, OIDC sign-in from another domain ends on an error page with status 400.
- Set the Site URL in **Site Configurations**. Email, RSS and sitemap links use it, not the domain of the request.

### REDIS_URL {#redis-url}

**Purpose**: Full Redis connection string used for background job processing.

**Requirements**:

- Must be a valid Redis connection URL
- Include protocol (`redis://` or `rediss://`)
- Must point to a reachable Redis instance

**Example**:

```bash
REDIS_URL=redis://localhost:6379
```

## Optional Variables {#optional-variables}

### KENER_BASE_PATH {#kener-base-path}

**Purpose**: Serve Kener from a subpath instead of the root domain.

**Use Case**: When running Kener behind a reverse proxy at a specific path.

**Default**: unset (domain root)

**Examples**:

```bash
# Serve at https://example.com/status
KENER_BASE_PATH=/status
```

**Important**:

- Must start with `/`
- No trailing slash
- Use the same value for the [source build](/docs/v4/setup/deployment#build-and-start-kener) and at runtime
- Update your reverse proxy configuration to match
- See [Reverse Proxy Setup](/docs/v4/guides/reverse-proxy) for nginx/Apache examples

### KENER_FORCE_LOCAL_LOGIN {#kener-force-local-login}

**Purpose**: Emergency override that re-enables the local (email/password) login form even when it is disabled in the [OpenID Connect settings](/docs/v4/oidc).

**Use Case**: Recovering access when local login is disabled and the OIDC identity provider is misconfigured or unreachable.

**Default**: unset (disabled)

**Examples**:

```bash
KENER_FORCE_LOCAL_LOGIN=true
```

**Important**:

- Remove the variable once the identity provider is reachable again

### PORT {#port}

**Purpose**: The port number Kener will listen on.

**Default**: `3000`

**Use Case**: When running multiple services or when port 3000 is already in use.

**Example**:

```bash
PORT=8080
```

> [!TIP]
> In production, it's common to use PORT=3000 and handle external port mapping via reverse proxy (nginx on port 80/443 → Kener on port 3000).

### KENER_DISABLE_COMPRESSION {#kener-disable-compression}

**Purpose**: Turn off gzip compression of HTTP responses.

**Default**: unset, which means compression is on.

**Use Case**: Set this to `true` when a reverse proxy in front of Kener already compresses responses, so the work is not done twice. Leave it unset otherwise. Compression matters most for status pages with many monitors, where the monitor data is the largest part of the response.

**Example**:

```bash
KENER_DISABLE_COMPRESSION=true
```

> [!NOTE]
> Only the exact value `true` turns compression off. Any other value leaves it on.

### TZ {#timezone}

**Purpose**: Set the timezone for server-side date/time operations.

**Default**: `UTC`

**Recommendation**: **Always use UTC** for consistency. Timezone display for users can be configured in the UI.

**Example**:

```bash
TZ=UTC
```

> [!NOTE]
> Kener sets `TZ=UTC` internally during startup. Changing this may cause inconsistent timestamp comparisons.

### NODE_ENV {#node-env}

**Purpose**: Specify the Node.js environment mode.

**Values**:

- `production` - Optimized performance, minimal logging
- `development` - Verbose logging, hot reload support

**Default**: `production`

**Example**:

```bash
# Development
NODE_ENV=development

# Production
NODE_ENV=production
```

**Impact**:

- Affects SvelteKit build optimizations
- Controls logging verbosity
- Enables/disables development-only features

### BODY_SIZE_LIMIT {#body-size-limit}

**Purpose**: Maximum allowed request body size. This is a SvelteKit setting that controls the largest payload the server will accept.

**Default**: `3M` (3 megabytes)

**When to Change**: Increase if you need to upload larger images through the admin panel or send larger API payloads.

**Format**: Number followed by unit — `K` (kilobytes), `M` (megabytes), or `Infinity` for no limit.

**Example**:

```bash
BODY_SIZE_LIMIT=10M
```

> [!NOTE]
> The Docker image sets `BODY_SIZE_LIMIT=3M` by default. Override it by passing the variable to your container.

### HTTP_PROXY / HTTPS_PROXY / NO_PROXY {#http-proxy}

**Purpose**: Route Kener's outbound HTTP through a forward proxy: API and Prometheus monitor checks, webhook/Discord/Slack triggers, Resend email, and OIDC discovery. HTTPS targets are tunnelled with `CONNECT`.

**Default**: unset (direct connections)

**Examples**:

```bash
HTTPS_PROXY=http://proxy.internal:3128
HTTP_PROXY=http://proxy.internal:3128
NO_PROXY=localhost,127.0.0.1,prometheus.lan,.internal
```

**Important**:

- Requires Node.js `>= 24.14`; the Docker image satisfies this.
- Proxy credentials go in the URL: `http://user:pass@proxy.internal:3128`. Percent-encode any reserved character in the username or password (`#` &rarr; `%23`, `/` &rarr; `%2F`, `?` &rarr; `%3F`, `@` &rarr; `%40`, `:` &rarr; `%3A`); an unencoded one changes where the URL ends. The same applies to a secret substituted into a monitor's **Proxy URL** &mdash; store the value already encoded.
- `NO_PROXY` accepts exact hosts, `host:port`, `.suffix`, `*.host`, and IPv4 ranges (`10.0.0.1-10.0.0.255`). CIDR is not supported. Put LAN Prometheus servers and Docker daemons here. Triggers, Resend and OIDC go through `fetch`, whose `NO_PROXY` matcher can differ from the monitors' on unusual entries; stick to hostnames and `.suffix` forms.
- An API or Prometheus monitor can set its own **Proxy URL** (for example `http://user:$PROXY_PASS@proxy.internal:3128`, with `$SECRET` substitution), which overrides these variables for that monitor.
- A monitor error of `Failed to establish tunnel to host:443 via …` means the proxy refused the connection: check the proxy credentials, or add the host to `NO_PROXY`.

### DOCKER_HOST / DOCKER_TLS_VERIFY {#docker-host}

**Purpose**: The connection a new [Docker monitor](/docs/v4/monitors/docker#default-connection) starts with, in the Docker CLI's own format. Set it when Kener reaches Docker through a socket proxy.

**Default**: unset (the form starts on `/var/run/docker.sock`)

**Example**:

```bash
DOCKER_HOST=tcp://docker-socket-proxy:2375
```

**Important**:

- Kener reads `unix://` and `tcp://` addresses. Set `DOCKER_TLS_VERIFY=1` or `DOCKER_TLS=1` to start on `tls`. Any other value logs one warning and keeps the socket.
- Only the dashboard form uses it as a default. Saved monitors and monitors created through the API keep the connection they were given. For credential-bearing addresses, the form uses a server-resolved `$DOCKER_HOST` reference; see [Default connection](/docs/v4/monitors/docker#default-connection).

## Integration Variables {#integration-variables}

For detailed configuration of these integrations, see their dedicated documentation pages.

### Email Configuration {#email-configuration}

Kener supports two email providers:

| Variable                          | Description          | Required For    |
| :-------------------------------- | :------------------- | :-------------- |
| `RESEND_API_KEY`                  | Resend API key       | Resend provider |
| `RESEND_SENDER_EMAIL`             | Sender email address | Resend provider |
| `SMTP_HOST`                       | SMTP server hostname | SMTP provider   |
| `SMTP_PORT`                       | SMTP server port     | SMTP provider   |
| `SMTP_USER`                       | SMTP username        | SMTP provider   |
| `SMTP_PASS` / `SMTP_PASSWORD`     | SMTP password        | SMTP provider   |
| `SMTP_FROM_EMAIL` / `SMTP_SENDER` | Sender email address | SMTP provider   |
| `SMTP_SECURE`                     | Use TLS (1 or 0)     | SMTP provider   |

**Example (Resend)**:

```bash
RESEND_API_KEY=re_123abc...
RESEND_SENDER_EMAIL=alerts@status.example.com
```

**Example (SMTP)**:

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=myemail@gmail.com
SMTP_PASS=app-specific-password
SMTP_FROM_EMAIL=alerts@example.com
SMTP_SECURE=1
```

📖 **See**: [Email Setup Guide](/docs/v4/setup/email-setup) for detailed configuration and troubleshooting.

### Database Configuration {#database-configuration}

| Variable                      | Description                                                  | Default                               |
| :---------------------------- | :----------------------------------------------------------- | :------------------------------------ |
| `DATABASE_URL`                | Full database connection string                              | `sqlite://./database/kener.sqlite.db` |
| `DATABASE_POOL_MIN`           | Minimum pool connections (PostgreSQL/MySQL)                  | `0`                                   |
| `DATABASE_POOL_MAX`           | Max web/request pool connections (PostgreSQL/MySQL)          | `10`                                  |
| `DATABASE_WORKER_POOL_MAX`    | Max background-job pool connections (PostgreSQL/MySQL)       | `5`                                   |
| `DATABASE_ACQUIRE_TIMEOUT_MS` | Wait for a free connection before failing (PostgreSQL/MySQL) | `15000`                               |
| `DATABASE_CREATE_TIMEOUT_MS`  | Wait for a new connection before failing (PostgreSQL/MySQL)  | `15000`                               |
| `DATABASE_IDLE_TIMEOUT_MS`    | Idle time before a connection is closed (PostgreSQL/MySQL)   | `30000`                               |
| `DATABASE_KEEPALIVE`          | TCP keepalive on connections (PostgreSQL/MySQL)              | `true`                                |

**Supported Databases**:

- SQLite (default)
- PostgreSQL
- MySQL/MariaDB

**Examples**:

```bash
# SQLite (default)
DATABASE_URL=sqlite://./database/kener.sqlite.db

# PostgreSQL
DATABASE_URL=postgresql://user:password@localhost:5432/kener

# MySQL
DATABASE_URL=mysql://user:password@localhost:3306/kener
```

📖 **See**: [Database Setup Guide](/docs/v4/setup/database-setup) for migration guides and [connection pool tuning](/docs/v4/setup/database-setup#connection-pool-tuning) for when to change the pool variables.

### Redis Configuration {#redis-configuration}

| Variable    | Description                  | Required |
| :---------- | :--------------------------- | :------- |
| `REDIS_URL` | Full Redis connection string | Yes      |

**Purpose**: Redis queue for background job processing.

**Example**:

```bash
REDIS_URL=redis://localhost:6379
```

📖 **See**: [Redis Setup Guide](/docs/v4/setup/redis-setup) for installation and performance benefits.

## Custom Environment Variables {#custom-variables}

Beyond built-in variables, Kener supports custom environment variables for use in monitors and alert triggers. This keeps sensitive credentials secure and out of your configuration.

Kener reads only environment variables whose names start with `KENER_VAR_`. A reference `$NAME` reads `KENER_VAR_NAME`, so `$API_TOKEN` reads `KENER_VAR_API_TOKEN`. A reference that already starts with `KENER_VAR_` reads that variable as written. No reference reads a variable without the prefix, except `$DOCKER_HOST` as the [default address of a Docker monitor](/docs/v4/monitors/docker#default-connection): `$KENER_SECRET_KEY` reads `KENER_VAR_KENER_SECRET_KEY`, never `KENER_SECRET_KEY`, because anyone who can edit a monitor or trigger could otherwise send a server secret to their own server. For the same reason, never copy a server variable such as `KENER_SECRET_KEY` into a `KENER_VAR_` name.

### Where Custom Variables Work {#where-custom-variables-work}

Custom variables (format: `$VARIABLE_NAME`) can be used in:

1. **Monitor URLs**
2. **Monitor Headers**
3. **Monitor Request Bodies**
4. **Monitor Connection Strings** (SQL monitors)
5. **Alert Trigger URLs**
6. **Alert Trigger Headers**
7. **Alert Trigger Bodies**
8. **Monitor Proxy URLs** (API and Prometheus monitors)
9. **Docker TLS Fields** (`tlsCa`, `tlsCert`, `tlsKey`)
10. **Token Request URL, Headers and Body** (API monitors)

### Variable Syntax {#variable-syntax}

Define `KENER_VAR_NAME` in the environment, and write `$NAME` in the monitor or trigger:

```bash
# In .env file
KENER_VAR_API_TOKEN=abc123xyz
KENER_VAR_WEBHOOK_SECRET=secret-key-here
KENER_VAR_DB_PASSWORD=secure-password
```

Then write `Bearer $API_TOKEN` in a header.

> [!IMPORTANT]
> Variable names are **case-sensitive**. Kener v4.2.2 and earlier read `$API_TOKEN` from `API_TOKEN`. Later versions read only `KENER_VAR_API_TOKEN`, so rename the variable when you upgrade. Kener logs a warning when it finds only the old name.

### Examples {#custom-variable-examples}

#### 1. API Monitor with Authentication {#api-auth-example}

**Environment Variables**:

```bash
KENER_VAR_API_KEY=sk_live_abc123...
KENER_VAR_API_SECRET=secret_xyz789...
```

**Monitor Configuration**:

```json
{
    "url": "https://api.service.com/health",
    "headers": [
        {
            "key": "Authorization",
            "value": "Bearer $API_KEY"
        },
        {
            "key": "X-API-Secret",
            "value": "$API_SECRET"
        }
    ]
}
```

**At Runtime**: Kener replaces `$API_KEY` and `$API_SECRET` with the values of `KENER_VAR_API_KEY` and `KENER_VAR_API_SECRET`.

#### 2. SQL Monitor with Secure Credentials {#sql-credentials-example}

**Environment Variables**:

```bash
KENER_VAR_DB_USER=kener_monitor
KENER_VAR_DB_PASSWORD=secure_db_password
KENER_VAR_DB_HOST=db.production.com
KENER_VAR_DB_NAME=production
```

**Monitor Configuration**:

```json
{
    "connectionString": "postgresql://$DB_USER:$DB_PASSWORD@$DB_HOST:5432/$DB_NAME"
}
```

#### 3. Webhook Trigger with Token {#webhook-token-example}

**Environment Variables**:

```bash
KENER_VAR_TELEGRAM_BOT_TOKEN=123456789:ABCdefGHIjklMNOpqrsTUVwxyz
KENER_VAR_PAGERDUTY_TOKEN=y_NbAkKc66ryYTWUXYEu
```

**Trigger URL**:

```
https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/sendMessage
```

**Trigger Headers**:

```json
[
    {
        "key": "Authorization",
        "value": "Token $PAGERDUTY_TOKEN"
    }
]
```

#### 4. Multiple Variables in One Field {#multiple-variables-example}

**Environment Variables**:

```bash
KENER_VAR_API_PROTOCOL=https
KENER_VAR_API_DOMAIN=api.example.com
KENER_VAR_API_VERSION=v2
KENER_VAR_API_KEY=secret123
```

**Monitor URL**:

```
$API_PROTOCOL://$API_DOMAIN/$API_VERSION/status?key=$API_KEY
```

**Result**:

```
https://api.example.com/v2/status?key=secret123
```

### Best Practices for Custom Variables {#custom-variable-best-practices}

#### Use Descriptive Names {#descriptive-names}

✅ **Good**:

- `$PRODUCTION_API_KEY`
- `$STAGING_DB_PASSWORD`
- `$SLACK_WEBHOOK_TOKEN`

❌ **Bad**:

- `$KEY1`
- `$TOKEN`
- `$VAR`

#### Group Related Variables {#group-variables}

```bash
# Production Database
KENER_VAR_PROD_DB_USER=kener
KENER_VAR_PROD_DB_PASS=secret123
KENER_VAR_PROD_DB_HOST=db.prod.com

# Staging Database
KENER_VAR_STAGING_DB_USER=kener_test
KENER_VAR_STAGING_DB_PASS=test123
KENER_VAR_STAGING_DB_HOST=db.staging.com
```

#### Never Commit .env Files {#never-commit-env}

Add to `.gitignore`:

```gitignore
.env
.env.local
.env.*.local
```

#### Document Required Variables {#document-variables}

Create `.env.example` with placeholders:

```bash
# Required for production API monitoring
KENER_VAR_PRODUCTION_API_KEY=your-key-here
KENER_VAR_PRODUCTION_API_SECRET=your-secret-here

# Required for database monitoring
KENER_VAR_DB_ADMIN_PASSWORD=your-password-here
```

#### Rotate Secrets Regularly {#rotate-secrets}

1. Generate new secret
2. Update `.env` file
3. Restart Kener
4. Verify monitors work
5. Revoke old secret

## Loading Environment Variables {#loading-variables}

### Development {#loading-development}

Create a `.env` file in the project root:

```bash
# .env
KENER_SECRET_KEY=dev-secret-key
DATABASE_URL=sqlite://./database/kener.sqlite.db

# Custom variables
API_KEY=test-key-123
```

Kener automatically loads `.env` on startup.

### Production {#loading-production}

#### Option 1: System Environment {#system-environment}

```bash
export KENER_SECRET_KEY=production-key
npm start
```

#### Option 2: .env File {#production-env-file}

```bash
# Create .env with production values
vi .env

# Start Kener (reads .env automatically)
npm start
```

#### Option 3: Docker Environment {#docker-environment}

```yaml
# docker-compose.yml
services:
    kener:
        image: rajnandan1/kener
        environment:
            - KENER_SECRET_KEY=${KENER_SECRET_KEY}
            - DATABASE_URL=postgresql://user:pass@db:5432/kener
        env_file:
            - .env
```

#### Option 4: Kubernetes Secrets {#kubernetes-secrets}

```yaml
apiVersion: v1
kind: Secret
metadata:
    name: kener-secrets
type: Opaque
data:
    KENER_SECRET_KEY: <base64-encoded-value>
---
apiVersion: apps/v1
kind: Deployment
metadata:
    name: kener
spec:
    template:
        spec:
            containers:
                - name: kener
                  envFrom:
                      - secretRef:
                            name: kener-secrets
```

## Verifying Configuration {#verifying-configuration}

After setting environment variables:

1. **Start Kener**:

    ```bash
    npm start
    ```

2. **Check Startup Logs**:

    ```
    ✓ KENER_SECRET_KEY is set
    ✓ Database connected: postgresql://localhost:5432/kener
    ✓ Email configured: Resend
    ✓ Redis connected: redis://localhost:6379
    ✓ Kener is running on port 3000!
    ```

3. **Test Required Features**:
    - Log in to admin panel (validates `KENER_SECRET_KEY`)
    - Create a monitor with `$CUSTOM_VAR` (validates custom variables)
    - Send test email (validates email configuration)

4. **Warning Signs**:
    ```
    KENER_SECRET_KEY is not set. Sign-in, password reset, and API keys stay off until you set it, ...
    $API_KEY is not replaced: Kener reads only KENER_VAR_API_KEY, never API_KEY.
    ```

## Troubleshooting {#troubleshooting}

### Variables Not Loading {#variables-not-loading}

**Symptoms**: Monitor shows `$VARIABLE_NAME` literally instead of replaced value.

**Solutions**:

1. **Check .env file location**: Must be in project root (same directory as `package.json`)
2. **Restart Kener**: Changes to `.env` require restart
3. **Check variable name**: `$NAME` reads `KENER_VAR_NAME`, and the match is case-sensitive. Kener v4.2.2 and earlier read `NAME`
4. **Verify .env format**: Use `KEY=value` format (no spaces around `=`)

### Secret Key Warnings {#secret-key-warnings}

**Warning**: `KENER_SECRET_KEY is not set. Sign-in, password reset, and API keys stay off until you set it, ...`

**Impact**: The sign-in page shows **Set up not completed**, and `/api/v4` requests that send a Bearer key return HTTP 500.

**Warning**: `KENER_SECRET_KEY is a published example value, so anyone can forge sign-in sessions for this instance. ...`

**Impact**: The example values in these docs are public, so anyone can forge a sign-in session for your instance.

**Solution**: Set `KENER_SECRET_KEY` to the output of `openssl rand -base64 32`, then restart Kener. Changing the key signs everyone out and stops every existing API key.

### Database Connection Fails {#database-connection-fails}

**Error**: `Database connection failed`

**Check**:

- `DATABASE_URL` format is correct
- Database server is running
- Credentials are valid
- Network allows connection
- Database exists

**Test connection**:

```bash
# PostgreSQL
psql postgresql://user:pass@localhost:5432/kener

# MySQL
mysql -h localhost -u user -p kener
```

### Email Not Sending {#email-not-sending}

**Check**:

- Required variables are set (see [Email Configuration](#email-configuration))
- No typos in variable names
- SMTP credentials are valid
- Sender email is verified (for some providers)

**Test**:

Use the admin panel's "Test Email" feature (Settings → Email Configuration).

## Security Best Practices {#security-best-practices}

### 1. Use Strong Secrets {#use-strong-secrets}

Generate cryptographically secure keys:

```bash
# Good: 32+ characters, random
KENER_SECRET_KEY=$(openssl rand -base64 32)

# Bad: Short, predictable
KENER_SECRET_KEY=secret123
```

### 2. Separate Environments {#separate-environments}

Use different credentials for dev/staging/production:

```bash
# .env.development
DATABASE_URL=sqlite://./dev.db
API_KEY=test-key

# .env.production
DATABASE_URL=postgresql://prod-host/kener
API_KEY=prod-key-xxx
```

### 3. Restrict .env Permissions {#restrict-permissions}

```bash
chmod 600 .env
```

Only the owner can read/write.

### 4. Use Secret Management in Production {#use-secret-management}

For production deployments, consider:

- **AWS Secrets Manager**
- **HashiCorp Vault**
- **Azure Key Vault**
- **Google Cloud Secret Manager**

These provide:

- Automatic rotation
- Access logging
- Encryption at rest
- Fine-grained permissions

### 5. Monitor for Exposed Secrets {#monitor-exposed-secrets}

Use tools like:

- **git-secrets** - Prevents committing secrets
- **truffleHog** - Scans git history for secrets
- **GitHub Secret Scanning** - Automatic detection

## Next Steps {#next-steps}

- [Email Setup Guide](/docs/v4/setup/email-setup) - Configure email notifications
- [Database Setup Guide](/docs/v4/setup/database-setup) - Set up PostgreSQL or MySQL
- [Redis Setup Guide](/docs/v4/setup/redis-setup) - Enable background job processing
- [Monitor Configuration](/docs/v4/monitors/api) - Use custom variables in monitors
- [Alert Triggers](/docs/v4/alerting/triggers) - Use custom variables in webhooks
