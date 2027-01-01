import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import https from "https";
import type { AddressInfo } from "net";
import { AxiosProxyConfig, InstallEnvProxy } from "./proxy";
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

describe("the error of a check that goes through a proxy", () => {
  const server = http.createServer();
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
  const api = (proxy?: string, url = "https://target.invalid/") => {
    const evaluate = "(async function (code, time, data) { throw new Error(data); })";
    return new ApiCall({ tag: "api", type_data: { url, proxy, eval: evaluate } } as unknown as ApiMonitor).execute();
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
    expect(result.error_message).toBe(`${message} | Eval error: ${message}`);
  });

  it.each(proxies)("Prometheus: %s", async (_name, proxy) => {
    const result = await prometheus(proxy());
    expect(result.error_message).toBe(refused("target.invalid:443"));
  });

  it("Docker: a proxy from the environment", async () => {
    envProxy(`http://user:s3 cret@${address}`);
    expect((await docker()).error_message).toBe(refused("target.invalid:2376"));
  });

  it.each([
    ["API", api],
    ["Prometheus", prometheus],
  ])("%s: a $NAME value of the monitor", async (_name, check) => {
    vi.stubEnv("KENER_VAR_HOST", "hidden");
    const result = await check(`http://${address}`, "https://$HOST.invalid");
    expect(result.error_message).toContain(refused("********.invalid:443"));
    expect(result.error_message).not.toContain("hidden");
  });

  it.each([
    ["API", api],
    ["Prometheus", prometheus],
  ])("%s: a proxy URL that does not parse", async (_name, check) => {
    await expect(check("http://user:s3cret@[bad")).rejects.toThrow(/^Invalid proxy URL$/);
  });

  it("Docker: an environment proxy URL that does not parse", async () => {
    envProxy("http://user:s3cret@[bad");
    expect((await docker()).error_message).toBe("Invalid proxy URL");
  });
});
