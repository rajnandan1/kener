import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Mustache from "mustache";
import { alertToVariables, describeError, maintenanceToVariables, siteDataToVariables } from "./notification_utils.js";
import type { SiteDataTransformed } from "../controllers/siteDataController.js";
import emailTemplate from "../templates/email_alert_template.js";
import discordTemplate from "../templates/discord_alert_template.js";
import slackTemplate from "../templates/slack_alert_template.js";
import type { MonitorAlertConfigRecord, MonitorAlertV2Record } from "../types/db";
import type { SiteDataForNotification } from "./types.js";

const config: MonitorAlertConfigRecord = {
  id: 1,
  monitor_tag: "config-tag",
  alert_for: "STATUS",
  alert_value: "DOWN",
  failure_threshold: 1,
  success_threshold: 1,
  alert_description: "desc",
  create_incident: "NO",
  is_active: "YES",
  severity: "WARNING",
  created_at: new Date("2026-09-02T13:26:00.514Z"),
  updated_at: new Date("2026-09-02T13:26:00.514Z"),
};

const alert: MonitorAlertV2Record = {
  id: 7,
  config_id: 1,
  monitor_tag: null,
  incident_id: null,
  alert_status: "TRIGGERED",
  created_at: new Date("2026-09-02T13:26:00.514Z"),
  updated_at: new Date("2026-09-02T13:26:00.514Z"),
};

const site: SiteDataForNotification = {
  site_url: "https://status.example.com/",
  site_name: "Example",
  site_logo_url: "",
  colors_up: "",
  colors_down: "",
  colors_degraded: "",
  colors_maintenance: "",
};

// What the old alert_name used to be; the default templates must still render it.
const HEADLINE = "Alert my-api for STATUS DOWN TRIGGERED at 2026-09-02T13:26:00.514Z";
// JSON templates are rendered without HTML escaping, same as the senders do.
const raw = { escape: (text: string) => text };

describe("alertToVariables", () => {
  it("alert_name is only the monitor tag (#830)", () => {
    expect(alertToVariables(config, alert, site, "my-api").alert_name).toBe("my-api");
  });

  it("falls back to the config monitor tag, then 'unknown'", () => {
    expect(alertToVariables(config, alert, site).alert_name).toBe("config-tag");
    expect(alertToVariables({ ...config, monitor_tag: null }, alert, site).alert_name).toBe("unknown");
  });

  it("every default template still renders the full headline", () => {
    const vars = { ...alertToVariables(config, alert, site, "my-api"), ...site };

    expect(Mustache.render(emailTemplate.email_subject, vars)).toBe(HEADLINE);
    expect(Mustache.render(emailTemplate.email_body, vars)).toContain(`<h1 class="alert-title">${HEADLINE}</h1>`);

    const discord = JSON.parse(Mustache.render(discordTemplate.discord_body, vars, {}, raw));
    expect(discord.embeds[0].title).toBe(HEADLINE);

    // The Slack template carries raw newlines inside strings, so compare the rendered text, not parsed JSON.
    expect(Mustache.render(slackTemplate.slack_body, vars, {}, raw)).toContain(`"text": "*${HEADLINE}*"`);
  });
});

describe("describeError", () => {
  // A failed fetch() throws TypeError("fetch failed") and hides the real reason in `cause`
  // (a proxy tunnel refusal, a connect timeout). The trigger test shows this string.
  it("appends the cause to the message", () => {
    const err = new TypeError("fetch failed", { cause: new Error("Failed to establish tunnel to example.com:443") });
    expect(describeError(err)).toBe("fetch failed: Failed to establish tunnel to example.com:443");
  });

  it("walks to the innermost cause (undici nests the proxy refusal two deep)", () => {
    const tunnel = new Error("Proxy response (403) !== 200 when HTTP Tunneling");
    const cancelled = new Error("Request was cancelled.", { cause: tunnel });
    const err = new TypeError("fetch failed", { cause: cancelled });
    expect(describeError(err)).toBe("fetch failed: Proxy response (403) !== 200 when HTTP Tunneling");
  });

  it("returns the plain message when there is no cause, and stringifies non-errors", () => {
    expect(describeError(new Error("boom"))).toBe("boom");
    expect(describeError("nope")).toBe("nope");
    expect(describeError({ cause: 1 })).toBe("[object Object]");
  });
});

describe("maintenanceToVariables", () => {
  it("flags the mail as a maintenance one, for templates that style by it", () => {
    const event = {
      id: 3,
      maintenance_id: 5,
      title: "Database upgrade",
      description: "",
      start_date_time: 1767225600,
      end_date_time: 1767229200,
    } as unknown as Parameters<typeof maintenanceToVariables>[0];

    expect(maintenanceToVariables(event, "api", "has started", "start", "Maintenance Started").is_maintenance).toBe(
      true,
    );
  });

  it("links to the event, because the maintenance page reads the number as an event ID", () => {
    const event = {
      id: 9,
      maintenance_id: 4,
      title: "Database upgrade",
      description: "",
      start_date_time: 1767225600,
      end_date_time: 1767229200,
    } as unknown as Parameters<typeof maintenanceToVariables>[0];

    const url = maintenanceToVariables(event, "api", "x", "start", "Maintenance Started", site.site_url).cta_url;

    expect(url).toBe("https://status.example.com/maintenances/9");
  });

  it("prints start and end in UTC with a label, whatever the server timezone is", () => {
    const event = {
      id: 3,
      maintenance_id: 5,
      title: "Database upgrade",
      description: "",
      start_date_time: 1767225600, // 2026-01-01T00:00:00Z
      end_date_time: 1767229200,
    } as unknown as Parameters<typeof maintenanceToVariables>[0];

    const text = maintenanceToVariables(event, "api", "has started", "start", "Maintenance Started").update_text;

    expect(text).toContain("Jan 1, 2026, 12:00:00 AM UTC");
    expect(text).toContain("Jan 1, 2026, 1:00:00 AM UTC");
  });

  // 02:30 UTC wall-clock lands in America/New_York's non-existent 02:00-03:00 local hour.
  // formatInTimeZone feeds those UTC fields to host-local setters, which roll 02:30 forward to
  // 03:30 on a NY host (run with TZ=America/New_York to see the old code shift the hour). Intl with
  // timeZone:"UTC" ignores the host zone, so the label and the time always agree.
  it("keeps the UTC time correct across a DST spring-forward instant", () => {
    const event = {
      id: 4,
      maintenance_id: 6,
      title: "DST window",
      description: "",
      start_date_time: 1772937000, // 2026-03-08T02:30:00Z
      end_date_time: 1772940600, // 2026-03-08T03:30:00Z
    } as unknown as Parameters<typeof maintenanceToVariables>[0];

    const text = maintenanceToVariables(event, "api", "has started", "start", "Maintenance Started").update_text;

    expect(text).toContain("Mar 8, 2026, 2:30:00 AM UTC");
    expect(text).toContain("Mar 8, 2026, 3:30:00 AM UTC");
  });
});

function siteData(siteURL: string): SiteDataTransformed {
  return {
    siteURL,
    siteName: "Example",
    logo: "/logo.png",
    colors: { UP: "#0f0", DOWN: "#f00", DEGRADED: "#ff0", MAINTENANCE: "#00f" },
  } as unknown as SiteDataTransformed;
}

describe("siteDataToVariables", () => {
  beforeEach(() => {
    vi.stubEnv("KENER_BASE_PATH", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("adds one slash to a Site URL saved without one", () => {
    const vars = siteDataToVariables(siteData("https://status.example.com"));
    expect(vars.site_url).toBe("https://status.example.com/");
    expect(vars.site_logo_url).toBe("https://status.example.com/logo.png");
  });

  it("does not add a second slash to a Site URL saved with one", () => {
    const vars = siteDataToVariables(siteData("https://status.example.com/"));
    expect(vars.site_url).toBe("https://status.example.com/");
    expect(vars.site_logo_url).toBe("https://status.example.com/logo.png");
  });

  it("keeps the base path once when KENER_BASE_PATH is set", () => {
    vi.stubEnv("KENER_BASE_PATH", "/status");
    const vars = siteDataToVariables(siteData("https://status.example.com/"));
    expect(vars.site_url).toBe("https://status.example.com/status/");
  });
});
