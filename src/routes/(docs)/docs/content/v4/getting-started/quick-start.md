---
title: Quick Start
description: Get Kener up and running in under 5 minutes
---

Get Kener up and running in under 5 minutes with this quick start guide.

For production-focused deployment details (Docker image options, Node.js server setup, and healthcheck URL), use [Deployment](/docs/v4/setup/deployment).

## Docker Quick Start {#docker-quick-start}

The fastest way to get started is with Docker Compose.

```bash
git clone https://github.com/rajnandan1/kener.git
cd kener

# Update KENER_SECRET_KEY and ORIGIN in docker-compose.yml before first run
docker compose up -d
```

Kener will be available at `http://localhost:3000`.

> [!IMPORTANT]
> Set a strong value for `KENER_SECRET_KEY` and set `ORIGIN` to your public URL in `docker-compose.yml` before starting.

### Build from local source (optional) {#docker-build-from-local-source-optional}

Before starting the stack, remove the Redis service's `ports` entry in `docker-compose.dev.yml` if only Kener needs Redis. The Kener container uses `redis://redis:6379` on the Compose network. If host tools also need Redis, change the port mapping to `127.0.0.1:6379:6379` to limit it to localhost.

```bash
docker compose -f docker-compose.dev.yml up -d --build
```

Need full deployment options? See [Deployment](/docs/v4/setup/deployment).

## Development Setup {#development-setup}

This example uses SQLite. Check the [database driver prerequisites](/docs/v4/setup/deployment#database-driver-prerequisites) before installing. For a new installation, `npm run init:env` creates `.env` with a unique random [`KENER_SECRET_KEY`](/docs/v4/setup/environment-variables#kener-secret-key).

**Switching from Docker** — In the original checkout, reuse your startup command and replace `up -d` or `up -d --build` with `stop`. Keep the same project name (`-p` or `COMPOSE_PROJECT_NAME`) and all `-f` arguments in their original order.

For example, to stop the two-file build for a project named `kener-local`, run `docker compose -p kener-local -f docker-compose.yml -f docker-compose.dev.yml stop`.

Stopping the stack frees port 3000 and, if published, Redis port 6379. To reuse that checkout, start with `npm ci` below.

```bash
git clone https://github.com/rajnandan1/kener.git
cd kener
npm ci
npm run init:env

# If you need local Redis, create it once. Later, use docker start kener-redis-local.
docker run -d --name kener-redis-local -p 127.0.0.1:6379:6379 redis:7-alpine

npm run dev
```

Open `http://localhost:3000`.

> [!NOTE]
> `npm run dev` automatically runs migration and seed steps via npm pre-scripts.
