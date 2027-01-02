---
title: Deployment
description: Deploy Kener with Docker or Node.js and verify service health with the healthcheck endpoint
---

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/spSvic?referralCode=1Pn7vs&utm_medium=integration&utm_source=template&utm_campaign=generic)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Frajnandan1%2Fkener)

Use this guide when moving from local testing to production. It includes `.env` examples for PostgreSQL, MySQL, subpath deployments, and the SMTP/Resend/MailKite email providers.

## Quick start with Docker Compose {#quick-start-with-docker-compose}

For most teams, Docker Compose is the fastest path to production.

1. Clone the repo.
2. Create a `.env` file.
3. Start services with Docker Compose.

Minimum required values:

- `KENER_SECRET_KEY`
- `ORIGIN` (for [several domains](/docs/v4/setup/environment-variables#several-domains), use `HOST_HEADER` instead)
- `REDIS_URL`

## Required and common variables {#required-and-common-variables}

| Variable           | Required | Notes                                                                                         |
| :----------------- | :------- | :-------------------------------------------------------------------------------------------- |
| `KENER_SECRET_KEY` | Yes      | Use a strong random secret                                                                    |
| `ORIGIN`           | Yes      | Public URL, no trailing slash                                                                 |
| `HOST_HEADER`      | No       | Replaces `ORIGIN` for [several domains](/docs/v4/setup/environment-variables#several-domains) |
| `REDIS_URL`        | Yes      | `redis://` or `rediss://`                                                                     |
| `DATABASE_URL`     | No       | Defaults to SQLite if omitted                                                                 |
| `PORT`             | No       | Defaults to `3000`                                                                            |
| `KENER_BASE_PATH`  | No       | Example: `/status`                                                                            |

For full variable reference, see [Environment Variables](/docs/v4/setup/environment-variables).

## .env examples {#env-examples}

### PostgreSQL + external Redis {#postgresql-external-redis}

```dotenv
KENER_SECRET_KEY=replace_with_a_long_random_secret
ORIGIN=https://status.example.com
DATABASE_URL=postgresql://kener:strongpassword@postgres.example.com:5432/kener
REDIS_URL=redis://redis.example.com:6379
PORT=3000
```

### MySQL + external Redis {#mysql-external-redis}

```dotenv
KENER_SECRET_KEY=replace_with_a_long_random_secret
ORIGIN=https://status.example.com
DATABASE_URL=mysql://kener:strongpassword@mysql.example.com:3306/kener
REDIS_URL=redis://redis.example.com:6379
PORT=3000
```

### Subpath deployment (`/status`) + PostgreSQL {#subpath-postgresql}

```dotenv
KENER_SECRET_KEY=replace_with_a_long_random_secret
ORIGIN=https://example.com
KENER_BASE_PATH=/status
DATABASE_URL=postgresql://kener:strongpassword@postgres.example.com:5432/kener
REDIS_URL=redis://redis.example.com:6379
PORT=3000
```

> [!IMPORTANT]
> Keep `ORIGIN` at the domain root. For a [source build](#build-and-start-kener), set `KENER_BASE_PATH` during the build as well as at runtime.

## Email examples in .env {#email-examples-in-env}

Add one of these blocks to any `.env` example above.

### SMTP enabled {#smtp-enabled}

```dotenv
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=mailer-user
SMTP_PASS=mailer-password
SMTP_FROM_EMAIL=status@example.com
SMTP_SECURE=0
```

### Resend enabled {#resend-enabled}

```dotenv
RESEND_API_KEY=re_xxxxxxxxxxxxx
RESEND_SENDER_EMAIL=status@example.com
```

### MailKite enabled {#mailkite-enabled}

```dotenv
MAILKITE_API_KEY=mk_xxxxxxxxxxxxx
MAILKITE_SENDER_EMAIL=status@example.com
```

> [!NOTE]
> If SMTP and Resend are both configured, SMTP is used first. MailKite is used when neither is configured. See [Email Setup](/docs/v4/setup/email-setup).

## Using the current Docker Compose with your own DB/Redis {#using-current-docker-compose-with-your-own-db-redis}

If your team already runs managed PostgreSQL/MySQL/Redis, keep `docker-compose.yml` and set connection URLs in `.env`.

### Example: current Compose + managed PostgreSQL/Redis {#compose-managed-postgres-redis}

```dotenv
KENER_SECRET_KEY=replace_with_a_long_random_secret
ORIGIN=https://status.example.com
DATABASE_URL=postgresql://kener:strongpassword@pg-managed.example.com:5432/kener
REDIS_URL=rediss://redis-managed.example.com:6380
PORT=3000
```

### Example: current Compose + managed MySQL/Redis {#compose-managed-mysql-redis}

```dotenv
KENER_SECRET_KEY=replace_with_a_long_random_secret
ORIGIN=https://status.example.com
DATABASE_URL=mysql://kener:strongpassword@mysql-managed.example.com:3306/kener
REDIS_URL=redis://redis-managed.example.com:6379
PORT=3000
```

## Docker Compose override examples (self-host DB/Redis) {#docker-compose-override-examples}

If you want PostgreSQL/MySQL/Redis containers in the same Docker Compose stack, add an override file and keep app variables in `.env`.

### Option A: `docker-compose.pg.yml` {#option-a-docker-compose-pg}

```yaml
services:
    postgres:
        image: postgres:16
        environment:
            POSTGRES_DB: kener
            POSTGRES_USER: kener
            POSTGRES_PASSWORD: kener_password
        volumes:
            - pg_data:/var/lib/postgresql/data

    redis:
        image: redis:7-alpine
        command: ["redis-server", "--appendonly", "yes"]
        volumes:
            - redis_data:/data

volumes:
    pg_data:
    redis_data:
```

Use with this `.env`:

```dotenv
KENER_SECRET_KEY=replace_with_a_long_random_secret
ORIGIN=https://status.example.com
DATABASE_URL=postgresql://kener:kener_password@postgres:5432/kener
REDIS_URL=redis://redis:6379
PORT=3000
```

### Option B: `docker-compose.mysql.yml` {#option-b-docker-compose-mysql}

```yaml
services:
    mysql:
        image: mysql:8
        environment:
            MYSQL_DATABASE: kener
            MYSQL_USER: kener
            MYSQL_PASSWORD: kener_password
            MYSQL_ROOT_PASSWORD: root_password
        command: ["--default-authentication-plugin=mysql_native_password"]
        volumes:
            - mysql_data:/var/lib/mysql

    redis:
        image: redis:7-alpine
        command: ["redis-server", "--appendonly", "yes"]
        volumes:
            - redis_data:/data

volumes:
    mysql_data:
    redis_data:
```

Use with this `.env`:

```dotenv
KENER_SECRET_KEY=replace_with_a_long_random_secret
ORIGIN=https://status.example.com
DATABASE_URL=mysql://kener:kener_password@mysql:3306/kener
REDIS_URL=redis://redis:6379
PORT=3000
```

> [!TIP]
> Keep secrets in `.env` and avoid hardcoding credentials in Compose files.

## Pre-built image deployment {#pre-built-image-deployment}

You can run official images from either registry:

- Docker Hub: `docker.io/rajnandan1/kener:latest`
- GHCR: `ghcr.io/rajnandan1/kener:latest`

Example using `.env`:

```bash
mkdir -p database

# .env should contain at least KENER_SECRET_KEY, ORIGIN, REDIS_URL
docker run -d \
  --name kener \
  -p 3000:3000 \
  -v "$(pwd)/database:/app/database" \
  --env-file .env \
  docker.io/rajnandan1/kener:latest
```

### Pre-built image with `/status` base path {#pre-built-status-base-path}

If you deploy Kener under the `/status` subpath, use the pre-built `-status` image instead of building your own. These images have `KENER_BASE_PATH=/status` baked in at build time:

| Variant          | Tag example                             |
| ---------------- | --------------------------------------- |
| Debian (default) | `rajnandan1/kener:latest-status`        |
| Alpine           | `rajnandan1/kener:latest-status-alpine` |
| Versioned        | `rajnandan1/kener:v4.0.16-status`       |

```bash
docker run -d \
  --name kener \
  -p 3000:3000 \
  -v "$(pwd)/database:/app/database" \
  --env-file .env \
  docker.io/rajnandan1/kener:latest-status
```

> [!IMPORTANT]
> Your `.env` must still set `KENER_BASE_PATH=/status` so the runtime knows the base path. The pre-built image only embeds it at build time for SvelteKit — both are required.

## Node.js deployment (without Docker) {#nodejs-deployment-without-docker}

Use this when you prefer managing runtime directly on a VM/server.

Requirements:

- Node.js `>= 24.14`
- Redis

### Database driver prerequisites {#database-driver-prerequisites}

Install dependencies and build in a clean checkout without a runtime `.env` file or exported secrets. On upgrades, reuse your existing configuration after the build and [preserve your SQLite database](#sqlite-upgrades) before starting Kener.

**PostgreSQL or MySQL** — To skip SQLite setup on a deployment server, replace `npm ci` below with `DATABASE_URL=postgresql:// npm ci` or `DATABASE_URL=mysql:// npm ci`. The installer only checks the prefix. These values apply to that command alone and contain no credentials.

**SQLite (default) and test environments** — Use the SQLite steps whenever you plan to run `npm test`, regardless of the database you use at runtime. `npm ci` opens an in-memory database and builds the driver from source only if the bundled binary cannot load. On Linux with glibc, the x64 and arm64 binaries require glibc 2.34 or later and `GLIBCXX_3.4.29` from libstdc++. Alpine uses separate musl binaries.

SQLite on 32-bit ARM, ppc64le and older glibc systems needs Python 3, `make` and a C++20 compiler that accepts `-std=c++20` (GCC 10 or later). Use the install command for your system in place of the plain `npm ci` below.

| System       | Install build tools                                       | Install Kener dependencies                                                  |
| ------------ | --------------------------------------------------------- | --------------------------------------------------------------------------- |
| Debian 11    | `sudo apt install python3 build-essential`                | `npm ci`                                                                    |
| Ubuntu 20.04 | `sudo apt install python3 build-essential gcc-10 g++-10`  | `CC=gcc-10 CXX=g++-10 npm ci`                                               |
| RHEL 8       | `sudo dnf install python3.11 make gcc-toolset-12-gcc-c++` | `source /opt/rh/gcc-toolset-12/enable && PYTHON=/usr/bin/python3.11 npm ci` |

If SQLite needs compilation and your server has no compiler, [install and build Kener](#build-and-start-kener) on a machine with the same OS version, CPU architecture and Node.js version. Copy `build/` and `node_modules/` into a checkout of the same Kener revision on the server. Run `npm run check:sqlite` there before starting Kener. Running `npm ci` again on the server would remove the compiled driver.

If you switch to SQLite later, run `npm run check:sqlite` before migrating. Use `npm run build:sqlite` with the same compiler settings to rebuild and verify the driver if needed.

### Build and configure Kener {#build-and-start-kener}

```bash
git clone https://github.com/rajnandan1/kener.git
cd kener
npm ci
```

Choose the build command for the public URL, including on upgrades.

| Public URL                   | Build command                           | Runtime `.env`                |
| :--------------------------- | :-------------------------------------- | :---------------------------- |
| `https://example.com`        | `npm run build`                         | Leave `KENER_BASE_PATH` unset |
| `https://example.com/status` | `KENER_BASE_PATH=/status npm run build` | Set `KENER_BASE_PATH=/status` |

SvelteKit builds asset URLs with this path. If you change the [subpath](/docs/v4/guides/base-path), rebuild with the new path and use the same value at runtime. Keep runtime secrets out of the build.

For a **new installation only**, generate `.env` with a unique random `KENER_SECRET_KEY`. The command refuses to overwrite an existing file. If you already have one, [replace any example key](/docs/v4/setup/environment-variables#kener-secret-key) before startup.

```bash
npm run init:env
```

Set `ORIGIN` to the site origin without the subpath (for example `https://example.com`) and `REDIS_URL` to your Redis address in `.env`. For PostgreSQL or MySQL, supply the real [`DATABASE_URL`](/docs/v4/setup/database-setup#quick-configuration) at runtime, before migrations or startup. A new SQLite installation can leave it unset.

### SQLite upgrades {#sqlite-upgrades}

Kener resolves the default `./database/kener.sqlite.db` and other relative paths from its working directory. Git omits the database, so starting in a new checkout can create an empty instance.

1. Block public access and stop Kener. Use the SQLite CLI's `.backup` command to save the existing database to a new file outside both checkouts.
2. Keep the existing private `KENER_SECRET_KEY`. Set `DATABASE_URL` to an [absolute SQLite URL](/docs/v4/setup/database-setup#sqlite) pointing to the existing file, or restore the backup at the same relative path in the new checkout. Verify that the file exists and Kener can write to it and its directory.
3. Keep public access blocked through startup. Sign in with an existing administrator account and confirm that your users and monitors are present before restoring access. If you see **Create Admin Account**, stop Kener and check the database path.

### Start Kener {#start-kener}

```bash
npm run start
```

## Healthcheck URL {#healthcheck-url}

Kener exposes a healthcheck endpoint from the server entrypoint.

- Default path: `https://your-domain/healthcheck`
- With base path (`KENER_BASE_PATH=/status`): `https://your-domain/status/healthcheck`

Quick verification:

```bash
curl -fsS https://your-domain/healthcheck
```

Expected response body:

```json
{ "status": "ok", "db": true, "redis": true }
```

`status` is `degraded` when the database or Redis is unreachable. The endpoint always returns HTTP 200 so healthcheck-driven restarters do not bounce the app while a dependency is down.

For orchestrators that should act on dependency health (load balancer readiness, alerting), pass `?strict=1` to get HTTP 503 when any component is down:

```bash
curl -fsS https://your-domain/healthcheck?strict=1
```

> [!WARNING]
> Do not point a restart-on-failure healthcheck (Docker `HEALTHCHECK`, Railway) at `?strict=1` — restarting Kener can not fix a dead database and will loop for the whole outage.

## Next steps {#next-steps}

- For reverse proxy and TLS setup, continue with [Reverse Proxy Setup](/docs/v4/guides/reverse-proxy).
- To deploy on Fly.io, follow [Deploy on Fly.io](/docs/v4/guides/fly).
- If you deploy under a subpath (`/status`), follow [Base Path Deployment](/docs/v4/guides/base-path).
- For initial local setup, see [Quick Start](/docs/v4/getting-started/quick-start).
- For database-specific guidance, see [Database Setup](/docs/v4/setup/database-setup).
- For email configuration details, see [Email Setup](/docs/v4/setup/email-setup).
