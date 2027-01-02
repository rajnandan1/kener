---
title: Basic Setup
description: Learn how to set up Kener with a simple configuration
---

Once you have Kener running, you should now have a basic status page up and running. However, you may want to customize it further to fit your needs. In this section, we will go through some of the basic setup options available in Kener.

Most of the default settings are designed to work out of the box, but you can customize them by using the dashboard.

## Customize {#customize}

### Site Configuration {#site-configuration}

- **Site Name**: The name of your status page. This will be displayed in the header and title of the page.
- **Site URL**: The URL of your status page. This is used for sharing and linking to your status page. A new install starts with the address from `ORIGIN`, without any path.

> [!IMPORTANT]
> Kener uses **Site URL** for links in account emails. Changing it requires `settings.write` and [`advanced.write`](/docs/v4/user-management#advanced-settings).

## Add your first monitor (website) {#add-your-first-monitor-website}

Use this flow to add a simple HTTP/website monitor.

### Step 1: Create a new monitor {#create-new-monitor}

1. Open **Manage → Monitors**.
2. Click **New Monitor**.
3. In **General Settings**, set at least:
    - **Tag** (unique id, e.g. `homepage`)
    - **Name** (display name)

### Step 2: Configure website check {#configure-website-check}

In **Configuration**, set **Monitor Type** to **HTTP/API** and enter your target URL.

Example target URL:

```text
https://example.com
```

Click **Test Monitor** to check the URL. Then click **Create Monitor** in **General Settings**, where you can also change the **Cron Schedule**.

### Step 3: Make it visible on status page {#make-monitor-visible}

Open **Page Visibility** and add the monitor to at least one page.

> [!IMPORTANT]
> A monitor not added to any page will not appear on the public status page.

### Step 4: Verify {#verify-monitor}

1. Open **View** from the monitor page.
2. Confirm it appears and starts collecting checks.

For all API/website monitor options, see [API Monitors](/docs/v4/monitors/api).
