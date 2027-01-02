---
title: Database Setup
description: Configure SQLite, PostgreSQL, or MySQL database for Kener
---

Kener stores monitor data, incidents, and subscriptions in a relational database.

Supported databases:

- **SQLite** (default)
- **PostgreSQL** (recommended for production)
- **MySQL**

## Quick configuration {#quick-configuration}

Set `DATABASE_URL` in `.env`.

```env
# Default (if omitted)
DATABASE_URL=sqlite://./database/kener.sqlite.db

# PostgreSQL
DATABASE_URL=postgresql://user:password@host:5432/kener

# MySQL
DATABASE_URL=mysql://user:password@host:3306/kener
```

Kener detects the database from the URL prefix:

- `sqlite://`
- `postgresql://`
- `mysql://`

## Minimum server sizing (CPU/RAM) {#minimum-server-sizing}

> [!NOTE]
> Based on practical Kener v4 deployment patterns (app + Redis + relational DB). If you scale monitor count or retention, scale resources accordingly.

### Kener app instance {#app-instance-sizing}

| Workload    | vCPU | RAM   | Typical use                            |
| ----------- | ---- | ----- | -------------------------------------- |
| Minimum     | 1    | 512MB | Testing, small personal setup          |
| Recommended | 1    | 1GB   | Small production (up to ~100 monitors) |
| Higher load | 2    | 2GB+  | 100+ monitors, higher request volume   |

### Database service {#database-service-sizing}

| Database   | Minimum           | Recommended                  |
| ---------- | ----------------- | ---------------------------- |
| SQLite     | Uses app disk/RAM | SSD storage, regular backups |
| PostgreSQL | 1 vCPU / 512MB    | 1 vCPU / 1-2GB               |
| MySQL      | 1 vCPU / 512MB    | 1 vCPU / 1-2GB               |

## SQLite {#sqlite}

Good for single-instance and simple deployments.

```env
DATABASE_URL=sqlite://./database/kener.sqlite.db
```

Custom path example:

```env
DATABASE_URL=sqlite:///var/lib/kener/kener.db
```

## PostgreSQL {#postgresql}

Recommended for production and multi-instance deployments.

```env
DATABASE_URL=postgresql://kener:password@localhost:5432/kener
```

With SSL:

```env
DATABASE_URL=postgresql://user:pass@host:5432/kener?sslmode=require
```

### Maintenance {#postgresql-maintenance}

Kener's nightly data-retention job deletes expired `monitoring_data` rows. Migrations lower that table's autovacuum thresholds (vacuum at ~1% dead rows, analyze at ~0.5% changed rows) so Postgres becomes eligible for its asynchronous maintenance soon after enough rows change — typically shortly after a nightly cleanup — instead of letting bloat accumulate for days and slow every page load.

If you upgrade an existing install whose `monitoring_data` is already large, run once after migrating:

```sql
VACUUM (ANALYZE) monitoring_data;
```

## MySQL {#mysql}

Use when MySQL/MariaDB is your standard stack.

Run the server with `time_zone` set to UTC (for example `--default-time-zone=+00:00`). Kener runs in UTC and reads `created_at`/`updated_at` as UTC; a non-UTC server session shifts them. See [/docs/v4/setup/environment-variables#timezone](/docs/v4/setup/environment-variables#timezone).

```env
DATABASE_URL=mysql://kener:password@localhost:3306/kener
```

Without TLS, Kener asks a MySQL 8 server for its public key to encrypt the password. On a network that you do not trust, connect with TLS. To refuse logins that need this key, add `?allowPublicKeyRetrieval=false` to the URL. If the URL already has a `?`, add `&allowPublicKeyRetrieval=false` instead. SQL monitors work the same way.

With TLS (`{"verifyIdentity":true}`, URL-encoded). Kener checks the certificate and its host name, so use a host name and not an IP address:

```env
DATABASE_URL=mysql://user:pass@host:3306/kener?ssl=%7B%22verifyIdentity%22%3Atrue%7D
```

## Connection pool tuning {#connection-pool-tuning}

For PostgreSQL and MySQL, Kener ships fail-fast, self-healing pool defaults: no permanently-idle connections, TCP keepalive on, and 15-second connection timeouts. This protects deployments on cloud networks (Railway, Docker Swarm overlays, Kubernetes) that silently drop idle TCP connections, which otherwise causes 500s after idle periods and can require a restart after a database outage.

Kener uses **two separate pools** so background work cannot starve page loads: a **web pool** (`DATABASE_POOL_MAX`) for HTTP requests and a **worker pool** (`DATABASE_WORKER_POOL_MAX`) for background jobs (monitor checks, alerting, scheduled tasks). A burst of background jobs can only exhaust the worker pool, leaving the web pool free to serve requests.

Override only if your setup needs it:

| Variable                      | Description                                                     | Default |
| ----------------------------- | --------------------------------------------------------------- | ------- |
| `DATABASE_POOL_MIN`           | Minimum pool connections (0 lets idle connections be reclaimed) | `0`     |
| `DATABASE_POOL_MAX`           | Max connections for the **web** (HTTP request) pool             | `10`    |
| `DATABASE_WORKER_POOL_MAX`    | Max connections for the **worker** (background job) pool        | `5`     |
| `DATABASE_ACQUIRE_TIMEOUT_MS` | How long a query waits for a free connection before failing     | `15000` |
| `DATABASE_CREATE_TIMEOUT_MS`  | How long a new connection attempt waits before failing          | `15000` |
| `DATABASE_IDLE_TIMEOUT_MS`    | How long a connection may sit idle before being closed          | `30000` |
| `DATABASE_KEEPALIVE`          | TCP keepalive on connections (`true`/`false`)                   | `true`  |

> [!IMPORTANT]
> Budget your pools against the database's `max_connections`: `replicas × (DATABASE_POOL_MAX + DATABASE_WORKER_POOL_MAX)` must stay below it. On small managed Postgres tiers (often capped near 20–25 connections), keep the defaults or lower them. Each `GET /` fans out several queries, so a web pool that is too small causes `KnexTimeoutError` under concurrent traffic.

> [!TIP]
> If your database is slow to accept connections (cold starts, cross-region), raise `DATABASE_ACQUIRE_TIMEOUT_MS` and `DATABASE_CREATE_TIMEOUT_MS` instead of disabling keepalive or raising `DATABASE_POOL_MIN`.

These variables have no effect on SQLite, which uses a single shared connection.

## Switching databases {#switching-databases}

1. Backup/export data.
2. Update `DATABASE_URL`.
3. Restart Kener.

> [!WARNING]
> Switching databases does **not** migrate existing data automatically.

## Troubleshooting {#troubleshooting}

- Connection failed: verify host, port, credentials, firewall.
- Migration failed: ensure DB exists and user can `CREATE`/`ALTER`.
- SQLite write error: ensure directory exists and is writable.
- `KnexTimeoutError: Timeout acquiring a connection`: every connection in the affected pool is busy, or the database is unreachable/too slow to accept new ones. If the database is healthy, raise the limit for the pool that timed out — `DATABASE_POOL_MAX` when page loads/HTTP requests fail, `DATABASE_WORKER_POOL_MAX` when background jobs (monitor checks, alerts) fail — within your `max_connections` budget. See [Connection pool tuning](#connection-pool-tuning). On PostgreSQL, if pool timeouts start after the database has been up for months, also check `monitoring_data` bloat — see [Maintenance](#postgresql-maintenance).
- `Connection terminated unexpectedly` after idle periods: the network dropped an idle connection; keepalive (on by default) prevents this — verify `DATABASE_KEEPALIVE` is not set to `false`.

## Environment variables {#environment-variables}

| Variable       | Description                | Default                               | Required |
| -------------- | -------------------------- | ------------------------------------- | -------- |
| `DATABASE_URL` | Database connection string | `sqlite://./database/kener.sqlite.db` | No       |

Pool tuning variables are listed in [Connection pool tuning](#connection-pool-tuning).
