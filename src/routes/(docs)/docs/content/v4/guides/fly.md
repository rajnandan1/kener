---
title: Deploy on Fly.io
description: Run Kener on Fly.io with Managed Postgres and Redis
---

[Fly.io](https://fly.io) runs the Kener Docker image, with Postgres and Redis on the same private network.

[Install flyctl](https://docs.fly.io/flyctl/install) v0.5.36 or later (`fly version upgrade` updates an old one) and log in with `fly auth login` before you start.

## Create the app {#create-the-app}

Create a `fly.toml` file in an empty folder. Use your own app name wherever this page says `my-kener`. Use a [region with Managed Postgres](https://docs.fly.io/reference/regions) near you wherever it says `iad`.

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

If Fly.io gives your app a different name, change `ORIGIN` in `fly.toml` to match it.

> [!IMPORTANT]
> Keep `auto_stop_machines` off. Kener can't check your monitors while the machine is stopped.

## Add Postgres and Redis {#add-postgres-and-redis}

Fly.io's Free plan can't create Redis databases. If you're on it, upgrade from the **Billing** page in the [dashboard](https://fly.io/dashboard) first.

If you have more than one Fly.io organization, pick the same one you used for the app.

1. Create a [Managed Postgres](https://docs.fly.io/postgres) database in the same region. The output includes the database password, so don't share it.

    ```bash
    fly mpg create --name my-kener-db --plan dev-256 --region iad
    ```

2. Attach it to your app. Pick `my-kener-db` and keep the default user and database. This sets `DATABASE_URL` for you, and `--hide-connection-string` keeps the password off your screen.

    ```bash
    fly mpg attach --hide-connection-string
    ```

3. Create a Redis database. Leave eviction off, since Kener keeps its job queues there.

    ```bash
    fly redis create --name my-kener-redis --plan "Fixed 250MB" --region iad --disable-eviction --no-replicas
    ```

4. Add the Redis URL to your app. Run this command, type `REDIS_URL=` followed by the URL from the output, press Enter, then press Ctrl+D. This keeps the password out of your shell history.

    ```bash
    fly secrets import
    ```

> [!NOTE]
> Postgres is $4 a month on the Developer plan, with up to 5GB of storage. Redis is $10 a month. The 1GB machine is about $6.70 a month in `iad`. The pay-as-you-go Redis plan costs more, because Kener checks its queues all the time.

The Developer plan pauses when nothing is connected and takes up to 25 seconds to wake. The two `DATABASE_` timeouts in `fly.toml` give it time.

## Deploy {#deploy}

> [!WARNING]
> Until the admin account exists, anyone who opens your URL can create it. Do step 2 as soon as the deploy finishes.

1. Deploy the app.

    ```bash
    fly deploy --ha=false
    ```

    `--ha=false` creates one machine instead of two. The Developer plan allows 20 connections and each Kener machine can use up to 15.

2. Open `https://my-kener.fly.dev/account/signin` and create your admin account.

3. Check the database and Redis connections. Both `db` and `redis` must be `true`. Right after a start, `redis` can be `false` once, so run it again.

    ```bash
    curl "https://my-kener.fly.dev/healthcheck?strict=1"
    ```

## Custom domain {#custom-domain}

1. Run `fly certs add status.example.com` and add the DNS records it shows you. Wait until `fly certs check status.example.com` shows that the certificate is issued.
2. Change `ORIGIN` in `fly.toml` to `https://status.example.com`.
3. Run `fly deploy`.
4. Update the Site URL in **Site Configurations**. Kener only copies it from `ORIGIN` on the first start.

## Email {#email}

Run `fly secrets import`, paste your [SMTP, Resend or MailKite settings](/docs/v4/setup/email-setup) one per line, then press Ctrl+D. For Resend:

```dotenv
RESEND_API_KEY=re_xxxxxxxxxxxxx
RESEND_SENDER_EMAIL=status@example.com
```

## Update Kener {#update-kener}

Run `fly deploy` in the folder with your `fly.toml`. It pulls the latest image and runs the database migrations.
