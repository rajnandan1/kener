import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import https from "https";
import type { AddressInfo } from "net";
import { AxiosProxyConfig, InstallEnvProxy, RedactErrorText } from "./proxy";
import ApiCall from "./services/apiCall";
import DockerCall from "./services/dockerCall";
import PrometheusCall from "./services/prometheusCall";
import type { ApiMonitor, DockerMonitor, PrometheusMonitor } from "./types/monitor";

describe("AxiosProxyConfig", () => {
  it("puts the monitor's proxy on both agents without disabling proxy routing or setting NO_PROXY", () => {
    const c = AxiosProxyConfig(" http://user:pw@proxy.internal:3128 ");
    expect(c).not.toHaveProperty("proxy");
    const expected = {
      HTTPS_PROXY: "http://user:pw@proxy.internal:3128",
      HTTP_PROXY: "http://user:pw@proxy.internal:3128",
    };
    expect(c.httpAgent.options.proxyEnv).toEqual(expected);
    expect(c.httpsAgent.options.proxyEnv).toEqual(expected);
    expect("NO_PROXY" in c.httpsAgent.options.proxyEnv).toBe(false);
  });

  it("falls back to the process env when the monitor has no proxy", () => {
    for (const proxy of [undefined, "", "   "]) {
      expect(AxiosProxyConfig(proxy).httpsAgent.options.proxyEnv).toBe(process.env);
    }
  });

  it("applies agent options to both agents and tls options to the https one only", () => {
    const c = AxiosProxyConfig("http://p:3128", { keepAlive: true }, { rejectUnauthorized: false });
    expect(c.httpAgent.options.keepAlive).toBe(true);
    expect(c.httpsAgent.options.keepAlive).toBe(true);
    expect(c.httpsAgent.options.rejectUnauthorized).toBe(false);
    expect("rejectUnauthorized" in c.httpAgent.options).toBe(false);
  });
});

describe("InstallEnvProxy", () => {
  let restore: (() => void) | undefined;
  afterEach(() => {
    restore?.();
    restore = undefined;
  });

  it("is a no-op when no proxy variable is set", () => {
    const before = https.globalAgent;
    expect(InstallEnvProxy({})).toBeUndefined();
    expect(https.globalAgent).toBe(before);
  });

  it("installs once per process (swaps the global agents) and hands back a restore function", () => {
    const [httpBefore, httpsBefore] = [http.globalAgent, https.globalAgent];
    // Node swaps each global agent only when its own scheme has a proxy variable.
    restore = InstallEnvProxy({ HTTPS_PROXY: "http://127.0.0.1:9", HTTP_PROXY: "http://127.0.0.1:9" });
    expect(typeof restore).toBe("function");
    expect(https.globalAgent).not.toBe(httpsBefore);
    expect(http.globalAgent).not.toBe(httpBefore);
    // second call in the same process: already installed
    expect(InstallEnvProxy({ HTTPS_PROXY: "http://127.0.0.1:9" })).toBeUndefined();
    restore?.();
    restore = undefined;
    expect(https.globalAgent).toBe(httpsBefore);
    expect(http.globalAgent).toBe(httpBefore);
  });

  it("reads the lowercase spelling too", () => {
    restore = InstallEnvProxy({ https_proxy: "http://127.0.0.1:9" });
    expect(typeof restore).toBe("function");
  });
});

describe("RedactErrorText", () => {
  // A server decides how long the text of an error is
  it("handles a long text in a short time", () => {
    const parts = ["a", "a.", " ", "via ", "://", "via a://"];
    const text = parts.map((part) => part.repeat(100_000 / part.length)).join(" ");
    const started = performance.now();
    RedactErrorText(`${text} via${" ".repeat(100_000)}`);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("the error of a check that goes through a proxy", () => {
  // As a forward proxy for a plain `http://` token URL, it answers with a token
  const server = http.createServer((_request, response) => response.end('{"access_token":"tok3n"}'));
  server.on("connect", (_request, socket) => socket.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n"));
  let address = "";

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    address = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => void server.close());
  beforeEach(() => {
    vi.stubEnv("NO_PROXY", "");
    vi.stubEnv("no_proxy", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  const envProxy = (url: string) => {
    for (const name of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) vi.stubEnv(name, url);
  };
  const refused = (target: string) =>
    `Failed to establish tunnel to ${target} via http://${address}: HTTP/1.1 407 Proxy Authentication Required`;
  // A newer Node names the proxy with a trailing slash
  const stored = (result: { error_message?: string | null }) =>
    result.error_message?.replaceAll(`${address}/: `, `${address}: `);

  /** Each returns the `proxy` of the monitor. */
  const proxies: Array<[string, () => string | undefined]> = [
    [
      "a $NAME password on the monitor",
      () => {
        vi.stubEnv("KENER_VAR_PROXY_PASS", "s3cret");
        return `http://user:$PROXY_PASS@${address}`;
      },
    ],
    ["a typed password on the monitor", () => `http://user:s3 cret@${address}`],
    ["a proxy from the environment", () => void envProxy(`http://user:s3 cret@${address}`)],
  ];

  // The eval throws what it receives, so that its input is part of the stored error too
  const api = (proxy?: string, url = "https://target.invalid/", settings: Record<string, unknown> = {}) => {
    const evaluate = "(async function (code, time, data) { throw new Error(data); })";
    const type_data = { url, proxy, eval: evaluate, ...settings };
    return new ApiCall({ tag: "api", type_data } as unknown as ApiMonitor).execute();
  };
  const prometheus = (proxy?: string, url = "https://target.invalid") =>
    new PrometheusCall({
      tag: "prom",
      type_data: { url, proxy, query: "up" },
    } as unknown as PrometheusMonitor).execute();
  const docker = () => {
    const type_data = { checkType: "daemon", connectionType: "tls", daemon: "target.invalid" };
    return new DockerCall({ tag: "docker", type_data } as unknown as DockerMonitor).execute();
  };

  it.each(proxies)("API: %s", async (_name, proxy) => {
    const result = await api(proxy());
    const message = refused("target.invalid:443");
    expect(stored(result)).toBe(`${message} | Eval error: ${message}`);
  });

  it.each(proxies)("Prometheus: %s", async (_name, proxy) => {
    const result = await prometheus(proxy());
    expect(stored(result)).toBe(refused("target.invalid:443"));
  });

  it("Docker: a proxy from the environment", async () => {
    envProxy(`http://user:s3 cret@${address}`);
    expect(stored(await docker())).toBe(refused("target.invalid:2376"));
  });

  it.each([
    ["API", api],
    ["Prometheus", prometheus],
  ])("%s: a $NAME value of the monitor", async (_name, check) => {
    vi.stubEnv("KENER_VAR_HOST", "hidden");
    const result = await check(`http://${address}`, "https://$HOST.invalid");
    expect(stored(result)).toContain(refused("********.invalid:443"));
    expect(result.error_message).not.toContain("hidden");
  });

  it("removes the login when a $NAME value is a part of the proxy URL", async () => {
    vi.stubEnv("KENER_VAR_WORD", "http");
    const headers = [{ key: "X-Word", value: "$WORD" }];
    const result = await api(`http://user:s3cret@${address}`, undefined, { headers });
    expect(result.error_message).toContain(`via ********://${address}`);
    expect(result.error_message).not.toContain("s3cret");
  });

  it("removes an access token from the error of the page request", async () => {
    const token_request = { url: "http://token.invalid/token" };
    const result = await api(`http://${address}`, "https://{{token}}.invalid/", { token_request });
    expect(stored(result)).toContain(refused("********.invalid:443"));
    expect(result.error_message).not.toContain("tok3n");
  });

  it.each([
    ["API", (proxy: string) => api(proxy, undefined, { eval: "" })],
    ["Prometheus", prometheus],
  ])("%s: a $NAME value that makes the proxy URL invalid", async (_name, check) => {
    vi.stubEnv("KENER_VAR_PROXY_PASS", "s3/cret");
    const result = await check(`http://user:$PROXY_PASS@${address}`);
    expect(result).toMatchObject({ status: "DOWN", error_message: "Invalid proxy URL" });
    expect(JSON.stringify(result)).not.toContain("s3");
  });

  it("Docker: an environment proxy URL that does not parse", async () => {
    envProxy("http://user:s3cret@[bad");
    expect((await docker()).error_message).toBe("Invalid proxy URL");
  });
});
