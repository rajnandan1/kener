---
title: Deploy on Fly.io
description: Run Kener on Fly.io with Managed Postgres and Redis
---

[Fly.io](https://fly.io) runs the Kener Docker image, with Postgres and Redis on the same private network.

[Install flyctl](https://docs.fly.io/flyctl/install) and log in with `fly auth login` before you start.

## Create the app {#create-the-app}

Create a `fly.toml` file in an empty folder. Change `my-kener` to your own app name in both places, and `iad` to a [region](https://docs.fly.io/reference/regions) near you.

```toml
app = "my-kener"
primary_region = "iad"

[build]
image = "rajnandan1/kener:latest"

[env]
ORIGIN = "https://my-kener.fly.dev"
DATABASE_ACQUIRE_TIMEOUT_MS = "30000"
DATABASE_CREATE_TIMEOUT_MS = "30000"

[http_service]
internal_port = 3000
force_https = true
auto_stop_machines = "off"
min_machines_running = 1

[[http_service.checks]]
path = "/healthcheck"
grace_period = "30s"
interval = "30s"
timeout = "5s"

[[vm]]
memory = "1gb"
```

Then create the app from that folder. This doesn't deploy it yet.

```bash
fly launch --copy-config --no-deploy --secret KENER_SECRET_KEY=$(openssl rand -hex 32)
```

> [!IMPORTANT]
> Keep `auto_stop_machines` off. Kener can't check your monitors while the machine is stopped.

## Add Postgres and Redis {#add-postgres-and-redis}

Fly.io's Free plan can't create Redis databases. If you're on it, upgrade from the **Billing** page in the [dashboard](https://fly.io/dashboard) first.

If you have more than one Fly.io organization, pick the same one you used for the app.

1. Create a [Managed Postgres](https://docs.fly.io/postgres) database in the same region.

```bash
fly mpg create --name my-kener-db --plan dev-256 --region iad
```

2. Attach it to your app and pick `my-kener-db` when asked. This sets `DATABASE_URL` for you.

```bash
fly mpg attach
```

3. Create a Redis database. Leave eviction off, since Kener keeps its job queues there.

```bash
fly redis create --name my-kener-redis --plan "Fixed 250MB" --region iad --disable-eviction --no-replicas
```

4. Copy the Redis URL from the output and add it to your app.

```bash
fly secrets set REDIS_URL="redis://..."
```

> [!NOTE]
> Postgres is $4 a month on the Developer plan, with up to 5GB of storage. Redis is $10 a month. The pay-as-you-go Redis plan costs more, because Kener checks its queues all the time.

The Developer plan pauses when nothing is connected and takes up to 25 seconds to wake. The two `DATABASE_` timeouts in `fly.toml` give it time.

## Deploy {#deploy}

```bash
fly deploy --ha=false
```

`--ha=false` creates one machine instead of two. The Developer plan allows 20 connections and each Kener machine can use 15.

Open `https://my-kener.fly.dev/account/signin` right away and create your admin account. Until you do, anyone with the URL can.

To check the database and Redis connections, run:

```bash
curl "https://my-kener.fly.dev/healthcheck?strict=1"
```

## Custom domain {#custom-domain}

1. Run `fly certs add status.example.com` and add the DNS records it shows you.
2. Change `ORIGIN` in `fly.toml` to `https://status.example.com`.
3. Run `fly deploy`.
4. Update the Site URL in **Site Configurations**. Kener only copies it from `ORIGIN` on the first start.

## Email {#email}

Add your [SMTP or Resend settings](/docs/v4/setup/email-setup) with `fly secrets set`:

```bash
fly secrets set RESEND_API_KEY=re_xxxxxxxxxxxxx RESEND_SENDER_EMAIL=status@example.com
```

## Update Kener {#update-kener}

Run `fly deploy` in the folder with your `fly.toml`. It pulls the latest image and runs the database migrations.
