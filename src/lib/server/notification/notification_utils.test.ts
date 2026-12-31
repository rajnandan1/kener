import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync } from "node:fs";
import Mustache from "mustache";
import {
  alertToVariables,
  describeError,
  formatMaintenanceTime,
  maintenanceDetailsToVariables,
  maintenanceFormatOptions,
  maintenanceToVariables,
  resolveMaintenanceLocale,
  siteDataToVariables,
} from "./notification_utils.js";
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

describe("maintenance mail variables", () => {
  const event = {
    id: 9,
    maintenance_id: 12,
    title: "Database upgrade",
    description: "Read **only** mode",
    start_date_time: 1768478400,
    end_date_time: 1768482000,
  } as unknown as Parameters<typeof maintenanceToVariables>[0];
  const summerEvent = {
    ...event,
    start_date_time: 1784116800,
    end_date_time: 1784120400,
  } as unknown as Parameters<typeof maintenanceToVariables>[0];
  const flags = [
    "is_maintenance_created",
    "is_maintenance_reminder",
    "is_maintenance_started",
    "is_maintenance_completed",
    "is_maintenance_cancelled",
  ];
  const beforeUpdateText = (statusMessage: string) => {
    const utc = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "medium", timeStyle: "medium" });
    const fmt = (ts: number) => utc.format(new Date(ts * 1000)) + " UTC";
    return (
      `Maintenance **${event.title}** ${statusMessage}\n\n` +
      `${event.description}\n\n` +
      `| Setting | Value |\n` +
      `| :--- | :--- |\n` +
      `| **Monitors** | api(DOWN) |\n` +
      `| **Start Time** | ${fmt(event.start_date_time)} |\n` +
      `| **End Time** | ${fmt(event.end_date_time)} |\n`
    );
  };

  it.each([
    ["created", "is_maintenance_created"],
    ["starting_soon", "is_maintenance_reminder"],
    ["ongoing", "is_maintenance_started"],
    ["completed", "is_maintenance_completed"],
    ["cancelled", "is_maintenance_cancelled"],
  ])("sets only the %s flag, %s", (suffix, flag) => {
    const vars = maintenanceToVariables(event, "api(DOWN)", "msg", suffix, "Maintenance", "https://s/", {
      now: 1768478400 - 3600,
    }) as unknown as Record<string, unknown>;

    expect(flags.filter((name) => name in vars)).toEqual([flag]);
    expect(vars[flag]).toBe(true);
    expect(vars).toMatchObject({
      maintenance_title: "Database upgrade",
      maintenance_description: "Read **only** mode",
      maintenance_monitors: "api(DOWN)",
      maintenance_start: "Jan 15, 2026, 12:00:00 PM UTC",
      maintenance_end: "Jan 15, 2026, 1:00:00 PM UTC",
      maintenance_timezone: "UTC",
      is_maintenance: true,
      update_subject: "Maintenance: Database upgrade",
      update_id: `maintenance_9_${suffix}`,
      cta_url: "https://s/maintenances/9",
      cta_text: "View Maintenance Details",
    });
    expect("maintenance_starts_in_minutes" in vars).toBe(suffix === "starting_soon");
    expect("is_maintenance_update" in vars).toBe(false);
    expect("maintenance_update_text" in vars).toBe(false);
  });

  it("builds the six maintenance variables alone, with the description as Markdown", () => {
    expect(
      maintenanceDetailsToVariables(event, "api(DOWN)", { timezone: "Europe/Paris", locale: "fr", now: 0 }),
    ).toEqual({
      maintenance_title: "Database upgrade",
      maintenance_description: "Read **only** mode",
      maintenance_monitors: "api(DOWN)",
      maintenance_start: "15 janv. 2026, 13:00:00 Europe/Paris (UTC+1)",
      maintenance_end: "15 janv. 2026, 14:00:00 Europe/Paris (UTC+1)",
      maintenance_timezone: "Europe/Paris",
    });
  });

  it("counts the minutes left before a reminded maintenance starts", () => {
    const vars = maintenanceToVariables(event, "api", "msg", "starting_soon", "Soon", "", {
      now: 1768478400 - 45 * 60,
    });

    expect(vars.maintenance_starts_in_minutes).toBe(45);
  });

  it("leaves the description empty when the maintenance has none", () => {
    const vars = maintenanceToVariables({ ...event, description: null }, "api", "msg", "created", "New");

    expect(vars.maintenance_description).toBe("");
  });

  it("shows Europe/Paris winter time, one hour ahead of UTC, with the zone name", () => {
    const vars = maintenanceToVariables(event, "api(DOWN)", "msg", "created", "New", "", {
      timezone: "Europe/Paris",
    });

    expect(vars.maintenance_start).toBe("Jan 15, 2026, 1:00:00 PM Europe/Paris (UTC+1)");
    expect(vars.maintenance_end).toBe("Jan 15, 2026, 2:00:00 PM Europe/Paris (UTC+1)");
    expect(vars.maintenance_timezone).toBe("Europe/Paris");
    expect(vars.update_text).toContain("Jan 15, 2026, 1:00:00 PM Europe/Paris (UTC+1)");
    expect(vars.update_text).toContain("Jan 15, 2026, 2:00:00 PM Europe/Paris (UTC+1)");
  });

  it("shows Europe/Paris summer time, two hours ahead of UTC, with the zone name", () => {
    const vars = maintenanceToVariables(summerEvent, "api(DOWN)", "msg", "created", "New", "", {
      timezone: "Europe/Paris",
    });

    expect(vars.maintenance_start).toBe("Jul 15, 2026, 2:00:00 PM Europe/Paris (UTC+2)");
    expect(vars.maintenance_end).toBe("Jul 15, 2026, 3:00:00 PM Europe/Paris (UTC+2)");
    expect(vars.update_text).toContain("Jul 15, 2026, 2:00:00 PM Europe/Paris (UTC+2)");
  });

  it("tells the repeated America/New_York hour apart by its offset when daylight saving time ends", () => {
    const fallBackEvent = {
      ...event,
      start_date_time: Date.parse("2026-11-01T05:45:00Z") / 1000,
      end_date_time: Date.parse("2026-11-01T06:15:00Z") / 1000,
    };

    const vars = maintenanceToVariables(fallBackEvent, "api(DOWN)", "msg", "created", "New", "", {
      timezone: "America/New_York",
    });

    expect(vars.maintenance_start).toBe("Nov 1, 2026, 1:45:00 AM America/New_York (UTC-4)");
    expect(vars.maintenance_end).toBe("Nov 1, 2026, 1:15:00 AM America/New_York (UTC-5)");
    expect(vars.update_text).toContain("| **Start Time** | Nov 1, 2026, 1:45:00 AM America/New_York (UTC-4) |");
    expect(vars.update_text).toContain("| **End Time** | Nov 1, 2026, 1:15:00 AM America/New_York (UTC-5) |");
    expect(maintenanceDetailsToVariables(fallBackEvent, "api(DOWN)", { timezone: "America/New_York" })).toMatchObject({
      maintenance_start: vars.maintenance_start,
      maintenance_end: vars.maintenance_end,
    });
  });

  it("keeps the UTC time without an offset", () => {
    expect(formatMaintenanceTime(1768478400, "UTC", "fr")).toBe("15 janv. 2026, 12:00:00 UTC");
  });

  it("writes maintenance_start in the site default language and keeps update_text in English", () => {
    const vars = maintenanceToVariables(event, "api(DOWN)", "msg", "created", "New", "", {
      timezone: "Europe/Paris",
      locale: "fr",
    });

    expect(vars.maintenance_start).toBe(formatMaintenanceTime(event.start_date_time, "Europe/Paris", "fr"));
    expect(vars.maintenance_start).toBe("15 janv. 2026, 13:00:00 Europe/Paris (UTC+1)");
    expect(vars.update_text).toContain("Jan 15, 2026, 1:00:00 PM Europe/Paris (UTC+1)");
  });

  it.each([undefined, "", "Mars/Olympus", "not a zone", 42])(
    "falls back to UTC for timezone %s and keeps update_text as before",
    (timezone) => {
      const vars = maintenanceToVariables(event, "api(DOWN)", "has started", "ongoing", "Started", "", {
        timezone: timezone as string,
      });

      expect(vars.maintenance_timezone).toBe("UTC");
      expect(vars.maintenance_start).toBe("Jan 15, 2026, 12:00:00 PM UTC");
      expect(vars.update_text).toBe(beforeUpdateText("has started"));
    },
  );

  it("keeps update_text as before when called without options", () => {
    expect(maintenanceToVariables(event, "api(DOWN)", "has started", "ongoing", "Started").update_text).toBe(
      beforeUpdateText("has started"),
    );
  });

  it.each([undefined, "", "xx", "not_a_locale!"])("formats in en-US when the language %s is unknown", (locale) => {
    expect(formatMaintenanceTime(1768478400, "UTC", locale)).toBe("Jan 15, 2026, 12:00:00 PM UTC");
  });

  it("formats in Danish for the dk language code", () => {
    expect(formatMaintenanceTime(1768478400, "UTC", "dk")).toBe("15. jan. 2026, 12.00.00 UTC");
  });

  it("knows the language of every locale file", () => {
    const codes = readdirSync(new URL("../../locales", import.meta.url)).map((name) => name.replace(".json", ""));

    expect(codes).toContain("dk");
    expect(codes.filter((code) => resolveMaintenanceLocale(code) === "en-US")).toEqual([]);
  });

  it("reads the timezone and default language from site data", () => {
    const siteData = {
      globalMaintenanceNotificationSettings: { timezone: "Europe/Paris" },
      i18n: { defaultLocale: "fr" },
    } as unknown as Parameters<typeof maintenanceFormatOptions>[0];

    expect(maintenanceFormatOptions(siteData)).toEqual({ timezone: "Europe/Paris", locale: "fr" });
    expect(maintenanceFormatOptions({} as Parameters<typeof maintenanceFormatOptions>[0])).toEqual({
      timezone: undefined,
      locale: undefined,
    });
  });
});
