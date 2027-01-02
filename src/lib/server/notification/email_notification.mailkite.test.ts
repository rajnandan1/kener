import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import send from "./email_notification";
import { IsEmailSetup, IsMailKiteSetup } from "../controllers/emailController";

const MAILKITE_ENV = ["MAILKITE_API_KEY", "MAILKITE_SENDER_EMAIL"] as const;
const OTHER_EMAIL_ENV = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_PASSWORD",
  "SMTP_FROM_EMAIL",
  "SMTP_SENDER",
  "RESEND_API_KEY",
  "RESEND_SENDER_EMAIL",
] as const;

function clearEmailEnv() {
  for (const name of [...MAILKITE_ENV, ...OTHER_EMAIL_ENV]) {
    vi.stubEnv(name, "");
  }
}

beforeEach(() => {
  clearEmailEnv();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("MailKite setup", () => {
  it("requires both the API key and sender email", () => {
    vi.stubEnv("MAILKITE_API_KEY", "mk_test_key");
    expect(IsMailKiteSetup()).toBe(false);
    expect(IsEmailSetup()).toBe(false);

    vi.stubEnv("MAILKITE_SENDER_EMAIL", "alerts@example.com");
    expect(IsMailKiteSetup()).toBe(true);
    expect(IsEmailSetup()).toBe(true);
  });

  it("marks email as configured for the admin indicators", () => {
    vi.stubEnv("MAILKITE_API_KEY", "mk_test_key");
    vi.stubEnv("MAILKITE_SENDER_EMAIL", "alerts@example.com");
    expect(IsEmailSetup()).toBe(true);
  });
});

describe("MailKite sending", () => {
  beforeEach(() => {
    vi.stubEnv("MAILKITE_API_KEY", "mk_test_key");
    vi.stubEnv("MAILKITE_SENDER_EMAIL", "alerts@example.com");
  });

  it("posts the message to the MailKite send API with Bearer auth", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "msg_123", status: "queued" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await send(
      "<p>Monitor {{alert_name}} is down</p>",
      "{{alert_name}} alert",
      { alert_name: "API" },
      ["ops@example.com"],
      undefined,
      "Monitor {{alert_name}} is down",
    );

    expect(result).toEqual({ id: "msg_123", status: "queued" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.mailkite.dev/v1/send");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      Authorization: "Bearer mk_test_key",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      from: "alerts@example.com",
      to: ["ops@example.com"],
      subject: "API alert",
      html: "<p>Monitor API is down</p>",
      text: "Monitor API is down",
    });
  });

  it("uses an explicit sender when one is passed", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "msg_1", status: "queued" })));
    vi.stubGlobal("fetch", fetchMock);

    await send("<p>Hi</p>", "Subject", {}, ["ops@example.com"], "sender@example.com");

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body)).from).toBe("sender@example.com");
  });

  it("throws the status and response body when MailKite returns an error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"error":"Invalid sender"}', { status: 422 })));

    await expect(send("<p>Hi</p>", "Subject", {}, ["ops@example.com"])).rejects.toThrow(
      'MailKite API error: 422 {"error":"Invalid sender"}',
    );
  });

  it("keeps Resend ahead of MailKite", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("RESEND_SENDER_EMAIL", "resend@example.com");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "email_1" }), { headers: { "Content-Type": "application/json" } }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await send("<p>Hi</p>", "Subject", {}, ["ops@example.com"]);

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).not.toContain("mailkite.dev");
  });
});
