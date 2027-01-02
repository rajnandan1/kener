import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import send from "./webhook_notification.js";

const answer = (body: string, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status })),
  );
const sendWith = (responseContains?: string) =>
  send("{}", {}, "https://api.example.com/sms", undefined, responseContains);

describe("the response check of a webhook", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports a 200 answer without the expected text as an error, in the log too", async () => {
    answer('"900"');

    const { error, details } = await sendWith('"100"');

    expect(error).toBe('Webhook answered HTTP 200, but the response does not contain: "100". Response: "900"');
    expect(details).toBe('"900"');
    expect(console.error).toHaveBeenCalledWith(error);
  });

  it("does not take a partial failure for the expected text", async () => {
    answer('{"success":"101","total_price":100}');

    expect(await sendWith('"100"')).toHaveProperty("error");
  });

  it.each(['"100"', '  "100" '])("reports an answer that contains %j as sent", async (expected) => {
    answer('{"success": "100"}');

    expect(await sendWith(expected)).toEqual({ success: true, status: 200, data: '{"success": "100"}' });
  });

  it.each([undefined, "", "  "])("accepts any 200 answer when the expected text is %j", async (expected) => {
    answer('"900"');

    expect(await sendWith(expected)).toEqual({ success: true, status: 200, data: '"900"' });
  });

  it("reports a 500 answer as an error although it contains the expected text", async () => {
    answer('"100"', 500);

    expect(await sendWith('"100"')).toMatchObject({ error: "Webhook request failed with status 500" });
  });

  it("shows only the start of a long answer in the error", async () => {
    answer("x".repeat(1000));

    expect((await sendWith("ok")).error).toMatch(/Response: x{200}$/);
  });
});
