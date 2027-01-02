import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import ApiCall from "./apiCall";
import type { ApiMonitor } from "../types/monitor";

vi.mock("axios", () => ({ default: vi.fn() }));
const mockedAxios = vi.mocked(axios);

beforeEach(() => {
  mockedAxios.mockReset();
  mockedAxios.mockResolvedValue({ status: 200, data: "ok" });
});

describe("ApiCall.execute", () => {
  it("does not throw in the constructor and records ERROR when type_data is null", async () => {
    // The worker constructs the service before calling execute(), so the
    // constructor must survive a malformed (null type_data) monitor and
    // execute() must record a result instead of leaving a gap in the timeline.
    const monitor = { tag: "api-test", type_data: null } as unknown as ApiMonitor;
    const r = await new ApiCall(monitor).execute();
    expect(r.status).toBe("DOWN");
    expect(r.type).toBe("ERROR");
    expect(r.error_message).toBe("API monitor is missing configuration");
  });
});

describe("the value of an API check", () => {
  it("keeps the elapsed time of a timeout", async () => {
    mockedAxios.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      throw Object.assign(new Error("timeout of 10ms exceeded"), { code: "ECONNABORTED" });
    });
    const monitor = { tag: "api-slow", type_data: { url: "https://example.com", method: "GET", timeout: 10 } };
    const r = await new ApiCall(monitor as ApiMonitor).execute();

    expect(r).toMatchObject({ status: "DOWN", type: "TIMEOUT" });
    expect(r.latency).toBeGreaterThan(0);
  });
});

// Kept tokens live in the module, so each test has its own token URL.
describe("an API check with a token request", () => {
  type TypeData = NonNullable<ApiMonitor["type_data"]>;
  const monitor = (tokenUrl: string, typeData: Partial<TypeData> = {}) =>
    ({
      tag: "api-token",
      type_data: {
        url: "https://example.com/page",
        method: "GET",
        token_request: { url: tokenUrl },
        ...typeData,
      },
    }) as ApiMonitor;
  const check = (m: ApiMonitor) => new ApiCall(m).execute();
  const urls = () => mockedAxios.mock.calls.map((call) => call[0] as unknown as string);
  const optionsOf = (i: number) => mockedAxios.mock.calls[i][1] as Record<string, any>;

  /** Answers a token URL with the next token, and the page with the next status. */
  const serve = (pageStatuses: number[] = [], token: () => unknown = () => ({ expires_in: 3600 })) => {
    let issued = 0;
    mockedAxios.mockImplementation((async (url: string) => {
      if (!url.includes("auth.example.com")) return { status: pageStatuses.shift() ?? 200, data: "ok" };
      return { status: 200, data: JSON.stringify({ access_token: `t${++issued}`, ...(token() as object) }) };
    }) as never);
  };

  it("sends the token request once, then uses the kept token", async () => {
    serve();
    const m = monitor("https://auth.example.com/kept");
    expect((await check(m)).status).toBe("UP");
    expect(mockedAxios).toHaveBeenCalledTimes(2);
    expect((await check(m)).status).toBe("UP");
    expect(mockedAxios).toHaveBeenCalledTimes(3);
    expect(optionsOf(2).headers.Authorization).toBe("Bearer t1");
  });

  it("gets a new token when the page answers 401 to a kept one", async () => {
    serve([200, 401, 200]);
    const m = monitor("https://auth.example.com/revoked");
    await check(m);
    expect((await check(m)).status).toBe("UP");
    expect(urls()).toHaveLength(5);
    expect(optionsOf(4).headers.Authorization).toBe("Bearer t2");
  });

  it("does not try a second time with a token that is new in this check", async () => {
    serve([401]);
    expect((await check(monitor("https://auth.example.com/new-401"))).status).toBe("DOWN");
    expect(mockedAxios).toHaveBeenCalledTimes(2);
  });

  it("replaces an Authorization header of the monitor, in any letter case", async () => {
    serve();
    const headers = [{ key: "authorization", value: "old" }];
    await check(monitor("https://auth.example.com/bearer", { headers }));
    expect(optionsOf(1).headers).toMatchObject({ Authorization: "Bearer t1" });
    expect(optionsOf(1).headers).not.toHaveProperty("authorization");
  });

  it.each([
    ["URL", { url: "https://example.com/page?t={{token}}" }, (o: any, url: string) => url.split("=")[1]],
    ["header", { headers: [{ key: "X-Token", value: "{{token}}" }] }, (o: any) => o.headers["X-Token"]],
    ["body", { body: "{{token}}" }, (o: any) => o.data],
  ])("puts the token in the %s when {{token}} is only there", async (place, typeData, read) => {
    serve();
    await check(monitor(`https://auth.example.com/only/${place}`, typeData));
    expect(read(optionsOf(1), urls()[1])).toBe("t1");
    expect(optionsOf(1).headers).not.toHaveProperty("Authorization");
  });

  it("sends a token that holds $NAME text as it is", async () => {
    process.env.KENER_VAR_SEC = "value";
    serve([], () => ({ access_token: "a$SEC" }));
    const headers = [
      { key: "X-Token", value: "{{token}}" },
      { key: "X-Sec", value: "$SEC" },
    ];
    await check(monitor("https://auth.example.com/dollar", { headers }));
    delete process.env.KENER_VAR_SEC;
    expect(optionsOf(1).headers).toMatchObject({ "X-Token": "a$SEC", "X-Sec": "value" });
  });

  it("gives the token request the proxy, the certificate setting and the timeout of the monitor", async () => {
    process.env.KENER_VAR_PROXY_PASS = "pw";
    serve();
    const proxy = "http://u:$PROXY_PASS@proxy.internal:3128";
    await check(monitor("https://auth.example.com/settings", { proxy, allowSelfSignedCert: true, timeout: 1234 }));
    delete process.env.KENER_VAR_PROXY_PASS;
    expect(optionsOf(0).timeout).toBe(1234);
    expect(optionsOf(0).httpsAgent.options.rejectUnauthorized).toBe(false);
    expect(optionsOf(0).httpsAgent.options.proxyEnv.HTTPS_PROXY).toBe("http://u:pw@proxy.internal:3128");
  });

  it("takes a $NAME value of the page request out of the token error", async () => {
    process.env.KENER_VAR_PROXY_PASS = "hunter22";
    mockedAxios.mockRejectedValue(new Error("tunnel refused for hunter22"));
    const proxy = "http://u:$PROXY_PASS@proxy.internal:3128";
    const r = await check(monitor("https://auth.example.com/hidden", { proxy }));
    delete process.env.KENER_VAR_PROXY_PASS;
    expect(r.error_message).toBe("Token request failed: tunnel refused for ********");
  });

  it("reports the time of the second page request after a second try", async () => {
    serve();
    const m = monitor("https://auth.example.com/latency");
    await check(m);
    let pages = 0;
    mockedAxios.mockImplementation((async (url: string) => {
      if (url.includes("auth.example.com")) return { status: 200, data: '{"access_token":"t2"}' };
      if (pages++) return { status: 200, data: "ok" };
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { status: 401, data: "" };
    }) as never);
    const r = await check(m);
    expect(r.status).toBe("UP");
    expect(r.latency).toBeLessThan(100);
  });

  it("sends a number in a header and a JSON object as the body", async () => {
    process.env.KENER_VAR_SEC = "s";
    serve();
    const number = (key: string, value: number) => [{ key, value: value as unknown as string }];
    const body = { id: 1 } as unknown as string;
    const r = await check(
      monitor("", {
        headers: number("X-Api-Version", 2),
        body,
        token_request: { url: "https://auth.example.com/numbers", headers: number("X-Tenant", 7), body: "$SEC" },
      }),
    );
    delete process.env.KENER_VAR_SEC;
    expect(r.status).toBe("UP");
    expect(optionsOf(0).headers["X-Tenant"]).toBe("7");
    expect(optionsOf(1).headers["X-Api-Version"]).toBe("2");
    expect(optionsOf(1).data).toEqual(body);
  });

  it("percent-encodes the token in the URL", async () => {
    serve([], () => ({ access_token: "a+b/c=" }));
    await check(monitor("https://auth.example.com/encoded", { url: "https://example.com/page?t={{token}}" }));
    expect(urls()[1]).toBe("https://example.com/page?t=a%2Bb%2Fc%3D");
  });

  it.each([
    ["encodes the token in a form body", "application/x-www-form-urlencoded; charset=utf-8", "t=a%2Bb%26c"],
    ["keeps the token in a text body", "text/plain", "t=a+b&c"],
  ])("%s", async (name, type, sent) => {
    serve([], () => ({ access_token: "a+b&c" }));
    const headers = [{ key: "content-type", value: type }];
    await check(monitor(`https://auth.example.com/form/${name.length}`, { headers, body: "t={{token}}" }));
    expect(optionsOf(1).data).toBe(sent);
  });

  it("puts the token in a body that is a JSON object", async () => {
    serve([], () => ({ access_token: 'a"b' }));
    const body = { auth: { token: "{{token}}" } } as unknown as string;
    await check(monitor("https://auth.example.com/object", { body }));
    expect(optionsOf(1).data).toEqual({ auth: { token: 'a"b' } });
    expect(optionsOf(1).headers).not.toHaveProperty("Authorization");
  });

  it.each([
    ["the added header", undefined, "Bearer t1"],
    ["a header with {{token}}", [{ key: "Authorization", value: "Token {{token}}" }], "Token t1"],
  ])("drops the user and password of the URL, which would replace %s", async (name, headers, sent) => {
    serve();
    const url = "https://user:p%40ss@example.com/page";
    await check(monitor(`https://auth.example.com/userinfo/${name.length}`, { url, headers }));
    expect(urls()[1]).toBe("https://example.com/page");
    expect(optionsOf(1).headers.Authorization).toBe(sent);
  });

  it("puts the token where {{token}} is, and then adds no header", async () => {
    serve([], () => ({ access_token: "a$b$&", expires_in: 3600 }));
    await check(
      monitor("https://auth.example.com/placed", {
        url: "https://example.com/page?t={{token}}",
        headers: [{ key: "X-Token", value: "{{token}}" }],
        body: "token={{token}}",
      }),
    );
    expect(urls()[1]).toBe("https://example.com/page?t=a%24b%24%26");
    expect(optionsOf(1).data).toBe("token=a$b$&");
    expect(optionsOf(1).headers["X-Token"]).toBe("a$b$&");
    expect(optionsOf(1).headers).not.toHaveProperty("Authorization");
  });

  it("leaves {{token}} as it is without a token request", async () => {
    await check(monitor("", { token_request: null, body: "{{token}}" }));
    expect(optionsOf(0).data).toBe("{{token}}");
    expect(mockedAxios).toHaveBeenCalledTimes(1);
  });

  it("does not follow a redirect of the token request when the page request follows them", async () => {
    serve();
    await check(monitor("https://auth.example.com/redirects", { follow_redirects: true }));
    expect(optionsOf(0).maxRedirects).toBe(0);
    expect(optionsOf(1).maxRedirects).toBe(5);
  });

  const failures: [string, () => Promise<unknown>, string, string][] = [
    [
      "401",
      async () => ({ status: 401, data: '{"error":"invalid_client"}' }),
      "Token request failed: HTTP 401 invalid_client",
      "ERROR",
    ],
    ["307", async () => ({ status: 307, data: "" }), "Token request failed: HTTP 307", "ERROR"],
    [
      "HTML",
      async () => ({ status: 200, data: "<html></html>" }),
      "Token request failed: the response has no text value at access_token",
      "ERROR",
    ],
    [
      "a timeout",
      async () => {
        throw Object.assign(new Error("timeout of 10000ms exceeded"), { code: "ECONNABORTED" });
      },
      "Token request failed: no answer after 10000ms",
      "TIMEOUT",
    ],
  ];
  it.each(failures)("is DOWN with no latency and no page request on %s", async (name, reply, message, type) => {
    mockedAxios.mockImplementation(reply as never);
    const r = await check(monitor(`https://auth.example.com/${encodeURIComponent(name)}`));
    expect(r).toEqual({ status: "DOWN", latency: null, type, error_message: message });
    expect(mockedAxios).toHaveBeenCalledTimes(1);
  });

  it("is DOWN when the second token request of a check fails", async () => {
    serve([200, 401]);
    const m = monitor("https://auth.example.com/second-fails");
    await check(m);
    mockedAxios.mockImplementation((async (url: string) =>
      url.includes("auth.example.com") ? { status: 500, data: "" } : { status: 401, data: "" }) as never);
    expect(await check(m)).toMatchObject({
      status: "DOWN",
      latency: null,
      error_message: "Token request failed: HTTP 500",
    });
  });

  it("is DOWN, and does not throw, without a token URL", async () => {
    const r = await check(monitor("", { token_request: {} as TypeData["token_request"] }));
    expect(r.error_message).toBe("Token request failed: the token URL is missing");
  });
});

describe("ApiCall proxy", () => {
  const withEnv = (key: string, value: string) => {
    const prev = process.env[key];
    process.env[key] = value;
    return () => {
      if (prev === undefined) delete process.env[key];
      else process.env[key] = prev;
    };
  };
  let restoreEnv: (() => void) | undefined;
  afterEach(() => {
    restoreEnv?.();
    restoreEnv = undefined;
  });

  const monitor = (overrides: Partial<NonNullable<ApiMonitor["type_data"]>> = {}): ApiMonitor =>
    ({
      tag: "api-proxy",
      type_data: { url: "https://example.com/health", method: "GET", ...overrides },
    }) as ApiMonitor;

  const optionsOfLastCall = () => mockedAxios.mock.calls[0][1] as Record<string, any>;

  it("routes through the monitor's own proxy, with $SECRET substituted, on both agents", async () => {
    restoreEnv = withEnv("KENER_VAR_PROXY_PASS", "pw");
    await new ApiCall(monitor({ proxy: "http://user:$PROXY_PASS@proxy.internal:3128" })).execute();
    const o = optionsOfLastCall();
    expect(o).not.toHaveProperty("proxy");
    const expected = {
      HTTPS_PROXY: "http://user:pw@proxy.internal:3128",
      HTTP_PROXY: "http://user:pw@proxy.internal:3128",
    };
    expect(o.httpsAgent.options.proxyEnv).toEqual(expected);
    expect(o.httpAgent.options.proxyEnv).toEqual(expected);
  });

  it("falls back to the process env (HTTP_PROXY / HTTPS_PROXY / NO_PROXY) without a monitor proxy", async () => {
    await new ApiCall(monitor()).execute();
    const o = optionsOfLastCall();
    expect(o).not.toHaveProperty("proxy");
    expect(o.httpsAgent.options.proxyEnv).toBe(process.env);
    expect(o.httpAgent.options.proxyEnv).toBe(process.env);
  });

  it("keeps allowSelfSignedCert on the https agent", async () => {
    await new ApiCall(monitor({ allowSelfSignedCert: true, proxy: "http://proxy.internal:3128" })).execute();
    expect(optionsOfLastCall().httpsAgent.options.rejectUnauthorized).toBe(false);
  });
});
